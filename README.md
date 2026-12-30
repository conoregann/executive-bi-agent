# Executive BI Agent

**Ask why revenue changed. Get an answer you can check.**

[![CI](https://github.com/conoregann/executive-bi-agent/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/conoregann/executive-bi-agent/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)

Executive BI Agent explains changes in monthly recurring revenue (MRR). It
calculates the change, finds the customers behind it, and links every claim to
its source.

![An answer for August 2026: MRR fell €1,670 (1.1%). A chart shows losses in red and gains in blue from one zero line, and a panel follows the figure to its calculation, queries, and source records](docs/images/answer.png)

> **Status:** runs on your computer. The company and all of its data are synthetic.
> Comparing live models and a public demo come [next](docs/plan.md).

## Quick start

Requires Docker with Compose 2.24 or later.

```bash
docker compose up --build
```

Open [127.0.0.1:3000](http://127.0.0.1:3000), sign in as `guest` with the password
`synthetic_demo_local_only`, and investigate August 2026. This user and the data are
synthetic, and only your computer can reach the app. `docker compose down` stops it and
keeps your investigations. To try the public demo's sign-in, without a password, put
`BI_DEMO=true` before the command.

<details>
<summary><strong>Run it for development</strong></summary>

Requires Node.js 22.14 or later in the 22 series ([.nvmrc](.nvmrc) pins the tested
version), pnpm 10, and Docker.

**1. Prepare the project.** Keep the default database URLs in `.env`.

```bash
pnpm install && pnpm build
[ -f .env ] || cp .env.example .env
docker compose up --detach --wait db && pnpm db:migrate && pnpm db:seed
```

**2. Create a user and start the API.**

```bash
set -a; source .env; set +a
BI_USER_PASSWORD='<choose a password>' pnpm --filter @executive-bi/api user:add analyst admin
pnpm --filter @executive-bi/api start
```

**3. Start the web app in a second terminal**, then open
[127.0.0.1:5173](http://127.0.0.1:5173).

```bash
pnpm --filter @executive-bi/web dev
```

If something fails, see [troubleshooting](infra/postgres/README.md#troubleshooting).

</details>

<details>
<summary><strong>Add a restricted user</strong></summary>

In the development setup, list the customers the user may see:

```bash
BI_USER_PASSWORD='<choose a password>' pnpm --filter @executive-bi/api user:add acme_only restricted cust_acme
```

</details>

<details>
<summary><strong>Connect a model</strong></summary>

Add one provider to `.env`, then start the app again. In development, reload `.env`
first.

- **Without a model,** follow-ups use a fixed set of sources, and questions are read by
  fixed rules alone.
- **With one,** questions the rules cannot read are sent to the provider, without the
  names of your customers. Google may use free-tier content to improve its products.

| Provider | Variables                                                 |
| -------- | --------------------------------------------------------- |
| Gemini   | `GEMINI_API_KEY`, optionally `GEMINI_INVESTIGATION_MODEL` |
| OpenAI   | `OPENAI_API_KEY` and `OPENAI_INVESTIGATION_MODEL`         |

If both are set, Gemini is used unless `INVESTIGATION_MODEL_PROVIDER=openai`.

</details>

## Principles

| Principle                           | What it means                                                      |
| ----------------------------------- | ------------------------------------------------------------------ |
| **Code calculates; models propose** | A model can suggest sources and explanations, never a number.      |
| **Every claim opens its evidence**  | Each figure leads to its calculation, query, or document.          |
| **It says what it does not know**   | Missing or conflicting evidence is shown, not filled in.           |
| **Access follows the data**         | Removing a user's access also closes the answers they already had. |

## How it works

```mermaid
flowchart LR
  Q[Question, or month and customers] --> A[Check access]
  A --> C[Calculate and reconcile]
  C --> S[Search related records]
  S --> E[Store evidence]
  E --> R[Cited answer]
  M[Optional model] -. follow-up proposals .-> V[Validate]
  V -.-> E
```

If required figures are missing or do not add up, the investigation stops and
says why. See the [architecture](docs/architecture/README.md).

## Results

| Measure                                       | Result                                   | Target           |
| --------------------------------------------- | ---------------------------------------- | ---------------- |
| Automated tests                               | 279 passed                               | All              |
| Evidence and model-safety cases               | 47 of 47 passed                          | All              |
| First answer, 200 customers, one user         | 95% within 21.6 ms                       | Within 1 second  |
| First answer, 200 customers, 50 users at once | 95% within 336 ms, no failures           | Within 1 second  |
| Held-out questions read, fixed rules only     | 14 of 25 (56%)                           | 95%, **not met** |
| Held-out questions read, with a live model    | 22 of 25 (88%), one run on the free tier | 95%, **not met** |

In that one live run, the model also showed a cause in 6 of 7 cases where none could be
named. The application now avoids 6 of the 7 when the run is replayed with a stand-in
model, but no live run has confirmed it.

[Results](docs/results.md) explains each figure, its limits, and how to reproduce it.

## Documentation

| Read                                             | To learn                                  |
| ------------------------------------------------ | ----------------------------------------- |
| [Scope](docs/scope.md)                           | What is being built, and what is not      |
| [Plan](docs/plan.md)                             | Known weaknesses and next steps           |
| [Results](docs/results.md)                       | What has been measured, and how           |
| [Architecture](docs/architecture/README.md)      | How the system works today                |
| [Metric catalog](docs/metrics/metric-catalog.md) | How each metric is defined                |
| [Threat model](docs/threat-model.md)             | What could go wrong, and what prevents it |
| [Contributing](CONTRIBUTING.md)                  | How to make and check a change            |
| [Security](SECURITY.md)                          | How to report a vulnerability             |

Released under the [MIT licence](LICENSE).
