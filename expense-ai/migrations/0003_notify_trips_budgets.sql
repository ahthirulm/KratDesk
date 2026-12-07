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
