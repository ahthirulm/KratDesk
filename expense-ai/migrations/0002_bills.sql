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
