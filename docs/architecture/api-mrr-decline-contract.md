# MRR-decline API contract

## Scope

The development API exposes one integration boundary over the deterministic
MRR, company-knowledge, and MRR-decline investigation services. It reads the local synthetic PostgreSQL analytics views and labeled knowledge
fixtures in `data/synthetic`; it is not a production data-source adapter.

The boundary preserves the investigation contract: it never calculates metrics
outside `packages/metrics`, broadens document scope, exposes raw synthetic
records, or turns contextual documents into causal claims.

## Question resolution

`POST /v1/investigations/resolve-question` resolves bounded MRR-decline wording
without running tools or reserving an investigation. See the
[question contract](../discovery/question-contract.md) for inputs, typed outcomes,
UTC date rules and unsupported scope. Resolved months feed the endpoint below;
customer access is resolved from the authenticated user.

## Start an investigation

`POST /v1/investigations` requires `application/json` and accepts:

```json
{
  "investigationId": "august-decline",
  "month": "2026-08-01",
  "permittedCustomerIds": ["cust_acme"]
}
```

`investigationId` is an opaque identifier, `month` is a first-of-month UTC
calendar value, and `permittedCustomerIds` is optional but must contain 1–50
unique IDs when provided. These are requested filters, not access grants. The server intersects them with the active user scope and rejects out-of-scope IDs. Unknown fields are rejected before the investigation
runs. See the [user access contract](user-access-contract.md).

The record holds the ordered five-step plan, evidence IDs, drivers, and warnings.
See [responses](#responses) for each outcome.

## Read an investigation

All routes require `X-Session-Token: <sessionToken>`. Read and follow-up routes
serve only the investigation's [owner](user-access-contract.md#investigation-ownership):

- `GET /v1/investigations/:investigationId` returns the terminal record,
  including the month and customer scope that follow-ups inherit.
- `GET /v1/investigations/:investigationId/answer` returns the cited executive
  answer for completed investigations, or `422` when required evidence is
  insufficient. See the [answer contract](investigation-answer-contract.md).
- `GET /v1/investigations/:investigationId/evidence/:evidenceId` returns one
  source-backed evidence item, including scope, freshness, integrity and
  supporting values or excerpt.

## Follow-ups

`POST /v1/investigations/:investigationId/follow-ups` continues a completed
investigation. The body names the `kind` of follow-up and a new
`investigationId`, plus only the fields that kind defines:

| `kind`                     | Parent                             | Other fields                                    | Contract                                               |
| -------------------------- | ---------------------------------- | ----------------------------------------------- | ------------------------------------------------------ |
| `customer_churn_follow_up` | MRR decline                        | None                                            | [Customer churn](customer-churn-follow-up-contract.md) |
| `mrr_country_follow_up`    | MRR decline                        | Optional `question`                             | [Investigation](investigation-contract.md)             |
| `mrr_customer_follow_up`   | Country comparison                 | `country`: a retained row, `null` if unassigned | [Investigation](investigation-contract.md)             |
| `mrr_cross_source`         | MRR decline or customer drill-down | `question`                                      | [Cross-source](cross-source-investigation-contract.md) |

```json
{
  "kind": "mrr_customer_follow_up",
  "investigationId": "august-accounts",
  "country": "DE"
}
```

The month and customer scope come from the parent. A request that states either,
or any other unknown field, returns `400` before anything runs. The optional
country `question` must match the
[supported wording](../discovery/question-contract.md); anything else returns
`422 unsupported`, so no constraint is silently dropped.

The child is an investigation of its own, stored with
`parentInvestigationId`, and uses the same read routes. Those reads validate
retained evidence without analytics, including after a restart.

## Responses

Starting and following up return the same shapes:

| Status            | HTTP  | Body                                                        |
| ----------------- | ----- | ----------------------------------------------------------- |
| `completed`       | `201` | `record` and `warnings`                                     |
| `blocked`         | `422` | `record` and `warnings`; the record is kept, with no answer |
| `invalid_request` | `400` | `error`                                                     |
| `unsupported`     | `422` | `error`                                                     |
| `invalid_parent`  | `422` | Nothing else; the parent is the wrong kind or not completed |
| `conflict`        | `409` | `error`; the investigation ID is already used               |

Only `completed` and `blocked` store anything. Ownership is checked before the
body, so another user's investigation returns `404` whatever is sent.

## Errors and limits

Missing or expired sessions return `401`; unknown IDs, missing evidence, and
another user's investigations return indistinguishable `404` responses. JSON request bodies are limited to 16 KiB.

A request whose URL, host, method, or headers cannot be parsed returns `400`
before routing or authentication. Losing an idle database connection does not
stop the API; the next query opens a new one. On `SIGINT` or `SIGTERM` the API
stops accepting connections and closes unfinished ones after five seconds.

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

## Runtime and storage

The API listens on `127.0.0.1` only. It requires `DATABASE_URL` pointing to a PostgreSQL database with
`infra/postgres/init/02-investigations.sql` and `05-access.sql` applied. `pnpm db:migrate` applies
the additive migration to an existing local volume. The app stores the plan
and its owner together before any tools run, then atomically stores the terminal record and full
evidence items. A reserved but non-terminal ID cannot be reused or read.

The running API requires `ANALYTICS_DATABASE_URL` using the dedicated
`executive_bi_analytics` role, separate from writable `DATABASE_URL` persistence.
This local synthetic role can select only the approved subscription and operational analytics views,
defaults to read-only transactions, and has a five-second statement timeout.
Run `pnpm db:migrate` for an existing volume. Analytics tool failures produce a retained blocked investigation (`422`);
persistence failures return a sanitized `503`. There is no JSON metric fallback. Retained evidence
remains readable independently of the analytics connection.
