-- Investigations are opened by their signed-in owner, without a separate token.
-- Databases upgraded before migrations were recorded may have dropped it already.
ALTER TABLE app.investigations DROP COLUMN IF EXISTS access_token_hash;
