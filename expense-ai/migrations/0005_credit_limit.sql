-- Credit card limit (minor units); balance stays negative = amount owed.
ALTER TABLE accounts ADD COLUMN credit_limit INTEGER;
