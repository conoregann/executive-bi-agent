# Architecture

This page describes the system as it exists. Intended additions are in the
[scope](../scope.md) and [plan](../plan.md).

## System

```text
Browser (apps/web)
   │  session token + investigation token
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
| `packages/investigations` | Plans, follow-ups, scope retention, and answer synthesis.                                                   |
| `packages/operations`     | CRM and support history, and active-user comparisons.                                                       |
| `packages/retrieval`      | Document access policies, chunking, and customer-scoped word-match search.                                  |
| `packages/ai`             | Model provider requests. Output is untrusted until the application validates it.                            |
| `infra/postgres`          | Local schema, seeds, migration, and verification. See the [database guide](../../infra/postgres/README.md). |
| `data/synthetic`          | Labeled fixtures: 5 customers, June–August 2026, and 2 documents.                                           |
| `evals`                   | Acceptance cases and a deterministic cross-source benchmark.                                                |

## Contracts

| Contract                                                             | Defines                                           |
| -------------------------------------------------------------------- | ------------------------------------------------- |
| [Investigation](investigation-contract.md)                           | Lifecycle, plans, follow-up scope, and stop rules |
| [Evidence](evidence-contract.md)                                     | Provenance, claim types, and citations            |
| [Investigation answer](investigation-answer-contract.md)             | Executive answers rebuilt from stored evidence    |
| [MRR-decline API](api-mrr-decline-contract.md)                       | Routes, inputs, and response codes                |
| [User access](user-access-contract.md)                               | Users, sessions, customer grants, and revocation  |
| [Trusted MRR service](trusted-mrr-service-contract.md)               | Metric operations and calculation rules           |
| [Analytics data](analytics-data-contract.md)                         | Database layers, fixtures, and verification       |
| [Company knowledge](company-knowledge-retrieval-contract.md)         | Document search and permission boundary           |
| [Customer churn follow-up](customer-churn-follow-up-contract.md)     | Churn calculation from a completed investigation  |
| [Cross-source investigation](cross-source-investigation-contract.md) | Operational context, model limits, and hypotheses |
| [Executive web](executive-web-contract.md)                           | Interface behavior, accessibility, and disclosure |
