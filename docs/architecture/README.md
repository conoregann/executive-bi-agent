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
   └─ writable role ──► app.*                users, sessions, investigations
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
| `data/synthetic`          | The company generator, five-customer test fixtures, and 2 documents.                                        |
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

The API listens on `127.0.0.1` only. It needs two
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

## Health and logs

Health routes need no credentials and reveal no detail:

| Route               | Meaning                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET /health/live`  | The process answers. Always `200` with `{ "status": "ok" }`.                                                      |
| `GET /health/ready` | Both databases answer within three seconds. Otherwise `503` with `{ "status": "unavailable" }`; the log says why. |

Every response carries a server-generated `X-Request-Id`; a client-supplied one is
ignored. The API writes one JSON object per line to standard output:

| Event                    | Written when                                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| `request`                | A response finished. Includes method, route, status, and duration. Successful health checks are omitted. |
| `request_aborted`        | The client left before the response finished.                                                            |
| `request_failed`         | An unexpected error became a `503`.                                                                      |
| `step_failed`            | A metric, source, search, or model error became a warning or a blocked record. Includes the step.        |
| `dependency_unavailable` | A readiness check failed. Includes the database.                                                         |
| `connection_lost`        | An idle database connection dropped. It belongs to no request, so it has no request ID.                  |

All other events include the request ID. Routes are logged as templates such as
`/v1/investigations/:id/answer`. Errors keep their name, code, and stack locations;
the message is dropped because it can quote questions, evidence, or credentials.
Bodies, headers, query strings, and record IDs are never logged.
