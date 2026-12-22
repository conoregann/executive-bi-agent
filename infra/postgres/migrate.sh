#!/bin/sh
# Applies each file in migrations/ once, in order, and records it.
set -eu
cd "$(dirname "$0")/migrations"

sql() {
  psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"
}
record() {
  echo "INSERT INTO public.schema_migrations (name, checksum) VALUES ('$1', '$2')"
}

if [ "$(sql -Atc "SELECT to_regclass('public.schema_migrations') IS NULL")" = t ]; then
  ledger='CREATE TABLE public.schema_migrations (
    name text PRIMARY KEY,
    checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )'
  # The last table added before migrations were recorded marks a full baseline.
  if [ "$(sql -Atc "SELECT to_regclass('app.investigation_owners') IS NOT NULL")" = t ]; then
    baseline=0001_baseline.sql
    checksum=$(sha256sum "$baseline" | cut -d ' ' -f 1)
    sql --single-transaction -c "$ledger" -c "$(record "$baseline" "$checksum")"
    echo "Already present: $baseline"
  elif [ "$(sql -Atc "SELECT to_regnamespace('raw') IS NOT NULL")" = t ]; then
    echo 'This database is too old to upgrade. Reseed it: see infra/postgres/README.md.' >&2
    exit 1
  else
    sql -c "$ledger"
  fi
fi

for file in *.sql; do
  checksum=$(sha256sum "$file" | cut -d ' ' -f 1)
  applied=$(sql -Atc "SELECT checksum FROM public.schema_migrations WHERE name = '$file'")
  if [ -z "$applied" ]; then
    sql --single-transaction -f "$file" -c "$(record "$file" "$checksum")"
    echo "Applied: $file"
  elif [ "$applied" != "$checksum" ]; then
    echo "$file changed after it was applied. Restore it and add a new migration." >&2
    exit 1
  fi
done
echo 'Database is up to date.'
