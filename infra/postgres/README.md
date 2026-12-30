# Database guide

The local app uses PostgreSQL 16 in Docker. All data is synthetic.

## Connections

| Variable                 | Role                                            | Access                                                                                     |
| ------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `DATABASE_URL`           | `executive_bi_app`, or the owner in development | Saves sessions and investigations in `app`, and reads its users. Only the owner adds users |
| `ANALYTICS_DATABASE_URL` | `executive_bi_analytics`                        | Reads approved `analytics` views; read-only by default, five-second timeout                |

The API requires both and refuses to start if the analytics connection uses
another role. When [hosted](../../docs/architecture/README.md#hosting), it also refuses
the owner and every password published in this repository. `POSTGRES_PORT` configures Docker only, so a changed port must also
be changed in both URLs. PostgreSQL accepts connections only from this computer.
After changing its port settings or pulling an update to them, run `pnpm db:up` to
recreate the container; its data is kept.

## Commands

| Command           | Use                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------- |
| `pnpm db:up`      | Start PostgreSQL. A new volume is empty.                                                          |
| `pnpm db:migrate` | Apply migrations that have not run yet. Safe to repeat.                                           |
| `pnpm db:seed`    | Replace the company data with the generated synthetic company. Users and investigations are kept. |
| `pnpm db:verify`  | Check schema, fixtures, reconciliation, and reader permissions.                                   |
| `pnpm db:test`    | Test migrations in a temporary database; yours is not used.                                       |
| `pnpm db:logs`    | Follow the database log.                                                                          |
| `pnpm db:down`    | Stop PostgreSQL and keep its data.                                                                |

`docker compose up --build` runs `setup.sh`, which migrates, sets the role passwords,
seeds, and adds the local demo user. With `BI_DEMO=true` it also lets the API start
[demo visits](../../docs/architecture/access-contract.md#demo-visits). To work without the app container, a new volume
needs `db:up`, `db:migrate`, then `db:seed`. After pulling an update,
run `db:migrate`, and `db:seed` if the synthetic company changed.

## Migrations

Files in `migrations/` define the schema and run in name order. Each runs once, in
its own transaction, and is recorded in `public.schema_migrations`. If one fails,
its changes are undone and later ones do not run.

To change the schema, add the next numbered file. Never edit an applied one:
`db:migrate` compares checksums and refuses to continue. Company data belongs in
`seed.sql`, not in a migration.

Databases created before migrations were recorded are recognized and upgraded in
place. Those without user accounts are too old and must be reseeded.

## Layers

| Schema      | Holds                                                                   |
| ----------- | ----------------------------------------------------------------------- |
| `raw`       | Source records, including each customer's dimensions for every month    |
| `staging`   | Conformed customer dimensions and subscription snapshots                |
| `analytics` | Views ready for metrics, and the only schema the analytics role reads   |
| `app`       | Users, sessions, customer grants, investigations, and daily model calls |

A subscription snapshot must have dimensions for the same customer and month.
Those dimensions never come from the current customer record, so editing a
customer does not rewrite history.

## Synthetic data

`data/synthetic/generate-company.mjs` generates the company from a fixed seed: 200
customers from January 2025 to August 2026, with monthly subscriptions, usage, CRM,
and support records. The same code always gives the same company. It writes:

| File                                                   | Use                                                                        |
| ------------------------------------------------------ | -------------------------------------------------------------------------- |
| `company.json`                                         | The whole company, loaded by `db:seed`. Generated on demand, not committed |
| `subscription-month-2026.json`, `operations-2026.json` | Test fixtures: five of the customers, June to August 2026                  |

`pnpm db:verify` checks that the database matches the generated company row for row
and that every month's movement explains its change in MRR.

The five fixture customers are written by hand, so tests can state their expected
results:

| Month  |    MRR | Scenario                                                          |
| ------ | -----: | ----------------------------------------------------------------- |
| June   | €4,800 | Berlin has two Starter subscriptions in GB; Nordic is active      |
| July   | €4,200 | Berlin moves to Growth in DE at the same €900; Nordic is inactive |
| August | €2,500 | €600 new, €200 expansion, €100 contraction, and €2,400 churned    |

For the whole company, MRR falls from €146,000 in July to €144,330 in August 2026.
Acme is the largest loss.

Some events are written on purpose in `stories.mjs`, such as a pricing dispute and an
unrelated outage. Their
[correct answers](../../evals/investigations/company-stories.md) are kept apart from
the data. Billing for December 2025 is deliberately incomplete, so December and
January 2026 cannot be investigated.

When changing data:

- When changing a story, change its correct answer first.
- Change the generator, never its output. Run
  `node data/synthetic/generate-company.mjs` and commit the fixtures if they change.
- Keep IDs stable across the generator and documents.
- Add a check to `verify.sql` for any change that affects a metric.

## Troubleshooting

| Symptom                                                | Cause and fix                                                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL is required`                             | Load `.env` in the API terminal: `set -a; source .env; set +a`.                                                           |
| Connection refused                                     | Wait until `docker compose ps` reports healthy, then check the port.                                                      |
| Password authentication failed                         | The volume keeps its original password. Changing `.env` does not update it; use the original or alter the role.           |
| `db:verify` reports differences, or `raw` is empty     | Run `pnpm db:seed`.                                                                                                       |
| A relation does not exist                              | Run `pnpm db:migrate`.                                                                                                    |
| Every new investigation returns `503` after an update  | Run `pnpm db:migrate`. Saved investigations are kept.                                                                     |
| An investigation is blocked with `422`                 | Required analytics were unavailable or did not reconcile. There is no fixture fallback.                                   |
| The API returns `503`                                  | Open `/health/ready`, then find the response's `X-Request-Id` in the API output.                                          |
| Only older country or customer follow-ups return `503` | They were saved with copies of their parent's evidence and cannot be read. Start a new investigation, or reseed as below. |
| Only older model-assisted reasons are unavailable      | They were saved under earlier rules for what supports a reason. Ask the follow-up again.                                  |

To reseed from scratch, stop the service, remove the `postgres_data` volume, and run
the three commands for a new volume.
This permanently deletes local users and investigations.
