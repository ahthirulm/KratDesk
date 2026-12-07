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
