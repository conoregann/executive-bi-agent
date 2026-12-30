-- The API signs in as this role instead of the owner. It reaches `app` only, and
-- cannot create users or grants. A hosted database must replace the password.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'executive_bi_app') THEN
    CREATE ROLE executive_bi_app LOGIN PASSWORD 'synthetic_app_local_only';
  END IF;
END
$$;
GRANT USAGE ON SCHEMA app TO executive_bi_app;
GRANT SELECT ON app.users, app.user_customer_scopes TO executive_bi_app;
GRANT SELECT, INSERT, UPDATE ON app.investigations, app.investigation_owners TO executive_bi_app;
GRANT SELECT, INSERT, DELETE ON app.sessions TO executive_bi_app;
