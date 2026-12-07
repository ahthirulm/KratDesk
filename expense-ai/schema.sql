
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
  pass_hash TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  pass_iter INTEGER NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 0,
  disabled INTEGER NOT NULL DEFAULT 0,
  base_currency TEXT NOT NULL DEFAULT 'USD',
  created_at INTEGER NOT NULL,
  last_login INTEGER
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ua TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE login_attempts (
  key TEXT PRIMARY KEY,
  fails INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  actor_id TEXT,
  action TEXT NOT NULL,
  target_id TEXT,
  detail TEXT
);

CREATE TABLE categories (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🏷️',
  color TEXT NOT NULL DEFAULT '#6366f1',
  PRIMARY KEY (user_id, name)
);

-- Amounts are integers in minor units (value x 100) for every currency.
CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'expense' CHECK (kind IN ('expense','income')),
  title TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  amount_usd INTEGER NOT NULL,
  category TEXT NOT NULL,
  note TEXT,
  date TEXT NOT NULL,
  account_id TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  raw_text TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_expenses_user_date ON expenses(user_id, date);

CREATE TABLE budgets (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,           -- '*' = overall monthly budget
  amount INTEGER NOT NULL CHECK (amount > 0), -- in the user's base currency
  PRIMARY KEY (user_id, category)
);

CREATE TABLE groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '👥',
  currency TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE TABLE group_members (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX idx_gm_user ON group_members(user_id);

CREATE TABLE group_expenses (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),      -- in group currency
  orig_amount INTEGER NOT NULL,
  orig_currency TEXT NOT NULL,
  paid_by TEXT NOT NULL REFERENCES users(id),
  date TEXT NOT NULL,
  note TEXT,
  split_mode TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ge_group ON group_expenses(group_id, date);
CREATE TABLE group_splits (
  expense_id TEXT NOT NULL REFERENCES group_expenses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (expense_id, user_id)
);
CREATE INDEX idx_gs_user ON group_splits(user_id);

CREATE TABLE group_settlements (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  from_user TEXT NOT NULL REFERENCES users(id),
  to_user TEXT NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  date TEXT NOT NULL,
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE loans (
  id TEXT PRIMARY KEY,
  lender_id TEXT NOT NULL REFERENCES users(id),
  borrower_id TEXT NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  note TEXT,
  date TEXT NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_loans_l ON loans(lender_id);
CREATE INDEX idx_loans_b ON loans(borrower_id);
CREATE TABLE loan_payments (
  id TEXT PRIMARY KEY,
  loan_id TEXT NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  date TEXT NOT NULL,
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE recurring (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  category TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'expense',
  frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly','yearly')),
  next_date TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  group_id TEXT REFERENCES groups(id) ON DELETE CASCADE,
  split_mode TEXT,
  split_json TEXT
);

CREATE TABLE fx_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  fetched_at INTEGER NOT NULL,
  rates TEXT NOT NULL
);

CREATE TABLE ai_usage (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

-- Bank / cash / card / wallet accounts. Balance = opening + income - expenses +/- transfers.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'bank' CHECK (type IN ('bank','cash','card','wallet','savings')),
  currency TEXT NOT NULL,
  opening_balance INTEGER NOT NULL DEFAULT 0,
  color TEXT NOT NULL DEFAULT '#6366f1',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_accounts_user ON accounts(user_id);
CREATE INDEX idx_expenses_account ON expenses(account_id);

CREATE TABLE transfers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  to_account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  amount_from INTEGER NOT NULL CHECK (amount_from > 0),
  amount_to INTEGER NOT NULL CHECK (amount_to > 0),
  date TEXT NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_transfers_user ON transfers(user_id);

-- Savings plans / goals
CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🎯',
  target INTEGER NOT NULL CHECK (target > 0),
  currency TEXT NOT NULL,
  deadline TEXT,
  account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  monthly_plan INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_goals_user ON goals(user_id);
CREATE TABLE goal_contributions (
  id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount <> 0),   -- negative = withdrawal
  date TEXT NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL
);

-- Scheduled payments (school fees, loan instalments, insurance, utilities…) with reminders.
CREATE TABLE bills (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  category TEXT NOT NULL,
  account_id TEXT,
  frequency TEXT NOT NULL CHECK (frequency IN ('once','weekly','monthly','quarterly','yearly')),
  next_due TEXT NOT NULL,
  total_installments INTEGER,            -- NULL = open-ended
  paid_count INTEGER NOT NULL DEFAULT 0,
  remind_days INTEGER NOT NULL DEFAULT 3,
  autopay INTEGER NOT NULL DEFAULT 0,    -- 1 = record automatically on the due date
  active INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_bills_user ON bills(user_id, active, next_due);

-- Notifications (in-app inbox + web push), email digest prefs, travel mode, shared (group) budgets.
ALTER TABLE users ADD COLUMN email TEXT;
ALTER TABLE users ADD COLUMN digest_monthly INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify_push INTEGER NOT NULL DEFAULT 1;

CREATE TABLE push_subs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  ua TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_push_user ON push_subs(user_id);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT,
  dedupe_key TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE UNIQUE INDEX idx_notif_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX idx_notif_user ON notifications(user_id, created_at);

CREATE TABLE group_budgets (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  category TEXT NOT NULL,            -- '*' = whole-group monthly budget
  amount INTEGER NOT NULL CHECK (amount > 0),   -- group currency, minor units
  PRIMARY KEY (group_id, category)
);

CREATE TABLE trips (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  currency TEXT NOT NULL,            -- local currency used while travelling
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  budget INTEGER,                    -- in the user's base currency, minor units
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_trips_user ON trips(user_id, start_date);
ALTER TABLE expenses ADD COLUMN trip_id TEXT;
CREATE INDEX idx_expenses_trip ON expenses(trip_id);

-- Loans with people who do NOT have an account here (friends, relatives, colleagues). Private to the owner; no approval step.
CREATE TABLE ext_loans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('lent','borrowed')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  note TEXT,
  date TEXT NOT NULL,
  due_date TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_xloans_user ON ext_loans(user_id, date);
CREATE TABLE ext_loan_payments (
  id TEXT PRIMARY KEY,
  loan_id TEXT NOT NULL REFERENCES ext_loans(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  date TEXT NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_xlp_loan ON ext_loan_payments(loan_id);

-- Credit card limit (minor units); balance stays negative = amount owed.
ALTER TABLE accounts ADD COLUMN credit_limit INTEGER;

-- Last 4 digits of a card / account number, so pasted bank SMS alerts can be matched to the right account.
ALTER TABLE accounts ADD COLUMN last4 TEXT;
