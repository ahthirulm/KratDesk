-- Last 4 digits of a card / account number, so pasted bank SMS alerts can be matched to the right account.
ALTER TABLE accounts ADD COLUMN last4 TEXT;
