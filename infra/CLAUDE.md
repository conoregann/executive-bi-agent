# Infrastructure Guide

`infra/` owns the local synthetic PostgreSQL lifecycle. Treat SQL here as a
schema and fixture contract, not an application query layer.

- Keep raw, staging, and analytics layers distinct. Expose metric-ready views
  only through the documented analytics boundary.
- Use explicit constraints and deterministic seeds. Preserve the existing
  customer-level MRR movement semantics and exact reconciliation checks.
- Do not add production endpoints, real credentials, destructive reset commands,
  or a path that grants generated SQL write access.
- Change the schema only by adding a numbered file to `postgres/migrations`.
  Never edit one that has been merged, and never put company data in one.
- Keep `seed.sql` synthetic and safe to repeat. It may replace rows in `raw`, but
  never touch `app`.

Run `pnpm db:verify` and `pnpm db:test` after edits to migrations, seeds, or
verification SQL. Update the database guide or metric catalog if a durable
schema boundary changes.
