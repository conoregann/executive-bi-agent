# Database guide

The local app uses PostgreSQL 16 in Docker. All data is synthetic.

## Connections

| Variable                 | Role                     | Access                                                                      |
| ------------------------ | ------------------------ | --------------------------------------------------------------------------- |
| `DATABASE_URL`           | Database owner           | Writes users, sessions, and investigations in `app`                         |
| `ANALYTICS_DATABASE_URL` | `executive_bi_analytics` | Reads approved `analytics` views; read-only by default, five-second timeout |

The API requires both and refuses to start if the analytics connection uses
another role. `POSTGRES_PORT` configures Docker only, so a changed port must also
be changed in both URLs. PostgreSQL accepts connections only from this computer.
After changing its port settings or pulling an update to them, run `pnpm db:up` to
recreate the container; its data is kept.

## Commands

| Command           | Use                                                             |
| ----------------- | --------------------------------------------------------------- |
| `pnpm db:up`      | Start PostgreSQL. A new volume is created and seeded.           |
| `pnpm db:migrate` | Bring an existing volume up to date. Safe to repeat.            |
| `pnpm db:verify`  | Check schema, fixtures, reconciliation, and reader permissions. |
| `pnpm db:logs`    | Follow the database log.                                        |
| `pnpm db:down`    | Stop PostgreSQL and keep its data.                              |

Files in `init/` run automatically only when the volume is first created.

## Troubleshooting

| Symptom                                                | Cause and fix                                                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL is required`                             | Load `.env` in the API terminal: `set -a; source .env; set +a`.                                                           |
| Connection refused                                     | Wait until `docker compose ps` reports healthy, then check the port.                                                      |
| Password authentication failed                         | The volume keeps its original password. Changing `.env` does not update it; use the original or alter the role.           |
| A relation does not exist                              | Run `pnpm db:migrate`.                                                                                                    |
| Every new investigation returns `503` after an update  | Run `pnpm db:migrate`. Saved investigations are kept.                                                                     |
| An investigation is blocked with `422`                 | Required analytics were unavailable or did not reconcile. There is no fixture fallback.                                   |
| The API returns `503`                                  | Open `/health/ready`, then find the response's `X-Request-Id` in the API output.                                          |
| Only older country or customer follow-ups return `503` | They were saved with copies of their parent's evidence and cannot be read. Start a new investigation, or reseed as below. |

To reseed from scratch, stop the service and remove the `postgres_data` volume.
This permanently deletes local users and investigations.
