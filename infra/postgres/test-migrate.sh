#!/bin/sh
# Tests migrate.sh in a temporary synthetic database; the main one is not used.
set -eu
workspace=$(dirname "$0")
main=$POSTGRES_DB
export POSTGRES_DB="synthetic_migration_test_$$"
copy=$(mktemp -d)

admin() { psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$main" -c "$1"; }
sql() { psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"; }
migrate() { sh "$copy/migrate.sh" >"$copy/output" 2>&1; }
seed() { sql --single-transaction -f "$workspace/seed.sql"; }
verify() { sql -f "$workspace/verify.sql" >"$copy/output"; }
fail() {
  echo "FAILED: $1" >&2
  cat "$copy/output" >&2
  exit 1
}
equals() { [ "$(sql -Atc "$2")" = "$3" ] || fail "$1"; }
reset() {
  admin "DROP DATABASE IF EXISTS $POSTGRES_DB"
  admin "CREATE DATABASE $POSTGRES_DB"
  rm -rf "$copy/migrations"
  cp -R "$workspace/migrate.sh" "$workspace/migrations" "$copy/"
}
trap 'admin "DROP DATABASE IF EXISTS $POSTGRES_DB"; rm -rf "$copy"' EXIT
export PGOPTIONS='-c client_min_messages=warning'

reset
count=$(ls "$copy"/migrations/*.sql | wc -l | tr -d ' ')
migrate || fail 'an empty database is migrated'
equals 'every migration is recorded' 'SELECT count(*) FROM public.schema_migrations' "$count"
equals 'migrations add no company data' 'SELECT count(*) FROM raw.customers' 0
seed
verify || fail 'a seeded database passes verification'

before=$(sql -Atc 'SELECT * FROM public.schema_migrations ORDER BY name')
migrate || fail 'migrating again succeeds'
equals 'migrating again changes nothing' 'SELECT * FROM public.schema_migrations ORDER BY name' "$before"
seed
verify || fail 'seeding again changes nothing'

# A database from before migrations were recorded, with a saved investigation.
reset
sql --single-transaction -f "$copy/migrations/0001_baseline.sql"
seed
sql -c "INSERT INTO app.investigations (investigation_id, plan, access_token_hash)
  VALUES ('synthetic_saved', '{}', repeat('0', 64))"
migrate || fail 'an unrecorded database is upgraded'
equals 'an upgrade records every migration' 'SELECT count(*) FROM public.schema_migrations' "$count"
equals 'an upgrade keeps investigations' 'SELECT investigation_id FROM app.investigations' synthetic_saved
verify || fail 'an upgraded database passes verification'

echo 'CREATE TABLE app.synthetic_partial (id int); SELECT 1/0;' >"$copy/migrations/9999_broken.sql"
if migrate; then fail 'a broken migration stops the run'; fi
equals 'a broken migration leaves nothing behind' "SELECT to_regclass('app.synthetic_partial') IS NULL" t
equals 'a broken migration is not recorded' 'SELECT count(*) FROM public.schema_migrations' "$count"
rm "$copy/migrations/9999_broken.sql"

echo '-- edited' >>"$copy/migrations/0001_baseline.sql"
if migrate; then fail 'an edited migration is refused'; fi
grep -q 'changed after it was applied' "$copy/output" || fail 'an edited migration is explained'

reset
sql -c 'CREATE SCHEMA raw'
if migrate; then fail 'a database older than the baseline is refused'; fi
grep -q 'too old to upgrade' "$copy/output" || fail 'an old database is explained'

echo 'Migration tests passed.'
