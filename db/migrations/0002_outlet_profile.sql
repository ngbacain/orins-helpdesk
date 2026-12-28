ALTER TABLE sessions ADD COLUMN identity_role text NOT NULL DEFAULT 'crew' CHECK (identity_role IN ('crew','so'));
