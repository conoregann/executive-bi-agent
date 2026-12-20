# Executive BI Agent

Ask why recurring revenue changed, and get an answer you can check.

Executive BI Agent investigates monthly recurring revenue (MRR) for a fictional
B2B SaaS company. It calculates the change, finds the customers behind it,
gathers related records, and links every claim to its source. When the evidence
is incomplete, it says so instead of guessing.

**Status:** working local prototype on a small synthetic dataset. See the
[scope](docs/scope.md) for the version 1 target and the [plan](docs/plan.md) for
known weaknesses and next steps.

## What works today

- Explain an MRR change for July or August 2026, for all or selected customers.
- See a revenue waterfall, the largest losses, and MRR by plan.
- Follow up by country, customer, or churn rate.
- Check CRM, support, usage, and document context for possible reasons.
- Open the query, calculation, record, or document behind each claim.
- Limit users to the customers and documents they are allowed to see.

Deterministic code calculates every number. An optional OpenAI or Gemini model
can propose which sources to check and which hypotheses fit the evidence; the
application validates those proposals.

## Quick start

You need Node.js 22 or later, pnpm 10, and Docker Desktop running.

**1. Install and prepare the database.**

```bash
pnpm install
[ -f .env ] || cp .env.example .env
docker compose up --detach --wait db
pnpm db:migrate
pnpm build
```

Check that `.env` contains `DATABASE_URL` and `ANALYTICS_DATABASE_URL`. With the
default local settings, these are:

```dotenv
DATABASE_URL=postgres://executive_bi:executive_bi_local_only@127.0.0.1:5433/executive_bi
ANALYTICS_DATABASE_URL=postgres://executive_bi_analytics:synthetic_analytics_local_only@127.0.0.1:5433/executive_bi
```

**2. Create a user and start the API.**

```bash
set -a; source .env; set +a
BI_USER_PASSWORD='<choose a password>' pnpm --filter @executive-bi/api user:add demo admin
pnpm --filter @executive-bi/api start
```

For a restricted user, replace `demo admin` with a name, `restricted`, and the
permitted customer IDs, such as `analyst restricted cust_acme`.

**3. Start the web app in a second terminal.**

```bash
pnpm --filter @executive-bi/web dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173), sign in, choose
**August 2026**, and select **Investigate MRR**.

If something fails, see [database troubleshooting](infra/postgres/README.md#troubleshooting).

## Optional model

Add a key to `.env`, then restart the API. Without one, cross-source
investigations use a fixed source selection.

| Provider | Variables                                                     |
| -------- | ------------------------------------------------------------- |
| Gemini   | `GEMINI_API_KEY`, and optionally `GEMINI_INVESTIGATION_MODEL` |
| OpenAI   | `OPENAI_API_KEY` and `OPENAI_INVESTIGATION_MODEL`             |
| Both set | Gemini is used unless `INVESTIGATION_MODEL_PROVIDER=openai`   |

A provider failure never switches providers or invents an explanation. The
[cross-source contract](docs/architecture/cross-source-investigation-contract.md)
covers validation and failure behavior.

## Repository

| Path             | Contents                                                               |
| ---------------- | ---------------------------------------------------------------------- |
| `apps/web`       | React and Vite interface                                               |
| `apps/api`       | Node.js HTTP API                                                       |
| `packages`       | Metrics, analytics, investigations, operations, retrieval, AI, schemas |
| `infra/postgres` | Local schema, seeds, and verification                                  |
| `data/synthetic` | Labeled synthetic fixtures                                             |
| `evals`          | Acceptance cases and the cross-source benchmark                        |
| `docs`           | [Scope, plan, architecture, and contracts](docs/README.md)             |

To make a change, read [CONTRIBUTING.md](CONTRIBUTING.md).
