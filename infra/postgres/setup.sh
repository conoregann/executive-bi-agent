#!/bin/sh
# Prepares a database for the app: migrations, role passwords, and synthetic data.
# Safe to repeat. Users and investigations are kept.
set -eu
: "${APP_DB_PASSWORD:?Set APP_DB_PASSWORD.}"
: "${ANALYTICS_DB_PASSWORD:?Set ANALYTICS_DB_PASSWORD.}"
cd "$(dirname "$0")"
sh migrate.sh

sql() {
  psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"
}
# Read by psql rather than passed as arguments, which other processes can see.
sql <<'SQL'
\getenv app_password APP_DB_PASSWORD
\getenv analytics_password ANALYTICS_DB_PASSWORD
ALTER ROLE executive_bi_app PASSWORD :'app_password';
ALTER ROLE executive_bi_analytics PASSWORD :'analytics_password';
SQL
sql --single-transaction -f seed.sql
if [ "${BI_DEMO:-}" = true ]; then
  sql -c 'GRANT EXECUTE ON FUNCTION app.start_visit(text, timestamptz), app.delete_old_visits() TO executive_bi_app'
else
  sql -c 'REVOKE EXECUTE ON FUNCTION app.start_visit(text, timestamptz), app.delete_old_visits() FROM executive_bi_app'
  # Visitors were promised that their questions go, and nothing else would delete them.
  sql -c "UPDATE app.users SET visit_started_at = '-infinity' WHERE visit_started_at IS NOT NULL" \
    -c 'SELECT app.delete_old_visits()' >/dev/null
fi
if [ "${BI_LOCAL_ONLY:-}" = true ]; then
  sql -f demo-user.sql
fi
echo 'Database is ready.'
