# Architecture

This page describes the system as it exists. Intended additions are in the
[scope](../scope.md) and [plan](../plan.md).

## System

```text
Browser (apps/web)
   │  session token
   ▼
Node.js API (apps/api) ──── optional ────► OpenAI or Gemini (packages/ai)
   │                                       proposes sources and hypotheses only
   ├─ packages/investigations   plan order, scope, answers
   ├─ packages/metrics          deterministic calculations
   ├─ packages/operations       CRM, support, and usage records
   └─ packages/retrieval        company documents
   │
   ├─ read-only role ─► analytics.*          PostgreSQL 16
   └─ app role ───────► app.*                users, sessions, investigations
```

## Request flow

1. The API authenticates the user and resolves their permitted customers.
2. It reserves a fixed plan before any tool runs.
3. Metric operations read approved analytics views, then calculate and reconcile.
4. Document search runs only within the customers behind the largest losses, and
   returns only documents the user's current access allows.
5. The record and its evidence are stored together and become immutable.
6. Every read rechecks the user's current customer and document access, then
   rebuilds the answer from stored evidence without querying analytics.

Missing or unreconciled metric evidence ends the investigation as `blocked`.

## Components

| Location                  | Responsibility                                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `apps/web`                | React interface. Formats trusted values; calculates no metrics.                                             |
| `apps/api`                | HTTP routes, sign-in, access checks, persistence, and wiring.                                               |
| `packages/schemas`        | Zod contracts, the one evidence shape, and shared value checks.                                             |
| `packages/analytics`      | Validated reads of subscription months from PostgreSQL or memory.                                           |
| `packages/metrics`        | MRR, movement, breakdowns, customer churn, and chart geometry.                                              |
| `packages/investigations` | The shared engine, plans, follow-ups, scope retention, and answer synthesis.                                |
| `packages/operations`     | CRM and support history, and active-user comparisons.                                                       |
| `packages/retrieval`      | Document access policies, chunking, and customer-scoped word-match search.                                  |
| `packages/ai`             | Model provider requests. Output is untrusted until the application validates it.                            |
| `infra/postgres`          | Local schema, seeds, migration, and verification. See the [database guide](../../infra/postgres/README.md). |
| `data/synthetic`          | The company generator, five-customer test fixtures, and 7 documents.                                        |
| `evals`                   | Acceptance cases and a deterministic cross-source benchmark.                                                |

## Contracts

| Contract                                    | Defines                                                          |
| ------------------------------------------- | ---------------------------------------------------------------- |
| [Investigations](investigation-contract.md) | Lifecycle, routes, each investigation, answers, and model limits |
| [Evidence](evidence-contract.md)            | Provenance, parent evidence, operational records, and documents  |
| [Access](access-contract.md)                | Sessions, ownership, customer and document access, revocation    |
| [Metrics](../metrics/metric-catalog.md)     | Definitions, source coverage, operations, and calculation rules  |

Two more describe the edges: the [question contract](../discovery/question-contract.md)
covers supported wording, and the [web contract](executive-web-contract.md) covers
the interface.

## Running the API

The API listens on `127.0.0.1` unless `HOST` names another address. It needs two
[database connections](../../infra/postgres/README.md#connections): one that writes
users, sessions, and investigations, and one that can only read approved analytics
views. If analytics fail, the investigation is stored as `blocked`; there is no
fallback to fixtures. If the other connection fails, the response is a `503`
without detail.

A request whose URL, host, method, or headers cannot be parsed returns `400`
before routing or sign-in. Losing an idle database connection does not stop the
API; the next query opens a new one. On `SIGINT` or `SIGTERM` the API stops
accepting connections and closes unfinished ones after five seconds. Responses
from the API's data routes are marked `no-store`.

## Hosting

The [Dockerfile](../../Dockerfile) builds two images. `app` is one process that serves
the API and the web page from one address, as a user without root rights. `setup`
prepares its database: run it before each new version of the app.

| Image   | Needs                                                                                                                                                                  |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setup` | The owner's `PGHOST`, `PGPASSWORD`, `POSTGRES_USER`, and `POSTGRES_DB`, plus an `APP_DB_PASSWORD` and `ANALYTICS_DB_PASSWORD` of your own for the two roles it creates |
| `app`   | `DATABASE_URL` for `executive_bi_app` and `ANALYTICS_DATABASE_URL` for `executive_bi_analytics`, with those passwords, and optionally a model key                      |

An app that other computers may reach counts as hosted. It then refuses to start with a
password published in this repository, as the database owner, or beside the local demo
user. `BI_LOCAL_ONLY=true` turns these checks off, for a container whose port is published
to its own computer alone, as in `docker-compose.yml`. Never set it on a host.

The app speaks plain HTTP. The host must provide HTTPS and redirect to it; the app then
tells browsers to use nothing else. Every response limits the page to its own files and
forbids other sites from framing it.

To run a public demo, set `BI_DEMO=true` for both images. The sign-in page then offers a
[visit](access-contract.md#demo-visits) without an account.

### Limits

A hosted app or a demo refuses requests over these limits with `429` and `Retry-After`:

| Requests                                 | From one address | From everyone    |
| ---------------------------------------- | ---------------- | ---------------- |
| All, except health checks and page files | 300 a minute     | None             |
| Sign-ins and new visits together         | 20 in 15 minutes | 500 visits a day |
| Investigations, follow-ups, questions    | 100 an hour      | 3,000 a day      |

The limits for everyone cover demo visitors only, so a busy demo never holds back a user
with an account. Counts live in the process, so a restart clears them. People behind one
network address share its limits, and an IPv6 /64 network counts as one address.

| Setting             | Meaning                                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PROXY_HOPS`        | How many of the host's proxies add to `X-Forwarded-For`. The default, 0, ignores that header, so everyone behind a proxy shares one address      |
| `MODEL_DAILY_CALLS` | Model calls allowed per UTC day, counted in the database. 200 by default when hosted or on a demo; otherwise unlimited unless set. 0 allows none |

Set `PROXY_HOPS` too high and a visitor can choose their own address. When the model calls
run out, questions are read by the rules alone and follow-ups read every approved source,
and the page says so. The limit counts calls, not money, so also set a spending limit with
the provider.

## Health and logs

Health routes need no credentials and reveal no detail:

| Route               | Meaning                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET /health/live`  | The process answers. Always `200` with `{ "status": "ok" }`.                                                      |
| `GET /health/ready` | Both databases answer within three seconds. Otherwise `503` with `{ "status": "unavailable" }`; the log says why. |

Every response carries a server-generated `X-Request-Id`; a client-supplied one is
ignored. The API writes one JSON object per line to standard output:

| Event                    | Written when                                                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `request`                | A response finished. A file of the page is logged as `web`. Includes method, route, status, and duration. Successful health checks are omitted. |
| `request_aborted`        | The client left before the response finished.                                                                                                   |
| `request_failed`         | An unexpected error became a `503`.                                                                                                             |
| `step_failed`            | A metric, source, search, or model error became a warning or a blocked record. Includes the step.                                               |
| `dependency_unavailable` | A readiness check failed. Includes the database.                                                                                                |
| `demo_reset_failed`      | Old demo visits could not be deleted. It is tried again within the hour. It has no request ID.                                                  |
| `connection_lost`        | An idle database connection dropped. It belongs to no request, so it has no request ID.                                                         |

Every other event includes the request ID. Routes are logged as templates such as
`/v1/investigations/:id/answer`. Errors keep their name, code, and stack locations;
the message is dropped because it can quote questions, evidence, or credentials.
Bodies, headers, query strings, and record IDs are never logged.
