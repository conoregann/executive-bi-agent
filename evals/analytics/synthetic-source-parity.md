# Synthetic subscription-month source parity

Contract: [database guide](../../infra/postgres/README.md).

| ID           | Condition                                                                                                     | Expected outcome                                                                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `source-001` | Fresh local PostgreSQL volume after `pnpm db:migrate` and `pnpm db:seed`, and the generated synthetic company | All subscription-month rows, dimensions, cancellation timestamps, and freshness match exactly; every month reconciles; the five fixture customers' MRR is 420,000 cents in July and 250,000 cents in August. |
| `source-002` | Existing local synthetic volume upgraded with `pnpm db:migrate`                                               | The migration is repeatable, preserves the existing MRR totals and saved investigations, and `pnpm db:verify` passes.                                                                                        |
| `source-003` | PostgreSQL repository receives an invalid month or a malformed database row                                   | An invalid month triggers no query; malformed or duplicate rows are rejected before metrics can use them.                                                                                                    |
