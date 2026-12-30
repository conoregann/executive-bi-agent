-- A public demo gives each visitor a user of their own, and deletes it with its
-- investigations after a day. Null means an operator added the user.
ALTER TABLE app.users ADD COLUMN visit_started_at timestamptz;

-- Model calls per UTC day, so that a restart does not renew the budget.
CREATE TABLE app.model_usage (
  day date PRIMARY KEY,
  calls integer NOT NULL CHECK (calls > 0)
);
REVOKE ALL ON app.model_usage FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON app.model_usage TO executive_bi_app;

-- The API's role still cannot write users or delete investigations itself. These two
-- functions do exactly this much, and setup.sh lets the role call them only on a demo.
-- A visitor sees every customer, all of them synthetic, and has no password.
CREATE FUNCTION app.start_visit(session_hash text, session_expires_at timestamptz)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH visitor AS (
    INSERT INTO app.users (user_id, username, password_hash, role, visit_started_at)
    SELECT id, id, 'none', 'admin', now()
    FROM (SELECT 'visitor_' || replace(gen_random_uuid()::text, '-', '') AS id) AS new
    RETURNING user_id
  )
  INSERT INTO app.sessions (token_hash, user_id, expires_at)
  SELECT session_hash, user_id, session_expires_at FROM visitor
  RETURNING user_id
$$;

CREATE FUNCTION app.delete_old_visits()
RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH old AS (
    SELECT user_id FROM app.users WHERE visit_started_at < now() - INTERVAL '24 hours'
  ), owned AS (
    DELETE FROM app.investigation_owners WHERE user_id IN (SELECT user_id FROM old)
    RETURNING investigation_id
  ), investigations AS (
    DELETE FROM app.investigations
    WHERE investigation_id IN (SELECT investigation_id FROM owned)
  ), visitors AS (
    DELETE FROM app.users WHERE user_id IN (SELECT user_id FROM old)
    RETURNING user_id
  )
  SELECT count(*) FROM visitors
$$;
REVOKE ALL ON FUNCTION app.start_visit(text, timestamptz), app.delete_old_visits() FROM PUBLIC;
