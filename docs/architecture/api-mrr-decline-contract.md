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

`POST /v1/investigations/mrr-decline` requires `application/json` and accepts:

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

Successful responses return the immutable investigation record, its ordered
five-step plan, evidence IDs, drivers, warnings, and a one-time 43-character
bearer access token. Store the token securely: it is not recoverable from the
server. A completed investigation
returns `201`; an evidence-blocked investigation returns `422`; invalid input
returns a contract-valid `400`; and a reused investigation ID returns `409`.

## Read an investigation

All routes require `X-Session-Token: <sessionToken>`. Read and follow-up routes also require `Authorization: Bearer <accessToken>`:

- `GET /v1/investigations/:investigationId` returns the terminal record.
- `GET /v1/investigations/:investigationId/answer` returns the cited executive
  answer for completed investigations, or `422` when required evidence is
  insufficient. See the [answer contract](investigation-answer-contract.md).
- `GET /v1/investigations/:investigationId/evidence/:evidenceId` returns one
  source-backed evidence item, including scope, freshness, integrity and
  supporting values or excerpt.
- `POST /v1/investigations/:investigationId/follow-up-context` accepts JSON
  `{ "month": "2026-08-01", "permittedCustomerIds": ["cust_acme"] }` and
  returns the completed record only when month and customer scope exactly
  match the stored request. It does not run tools.

## Follow-ups

### Customer churn

`POST /v1/investigations/:investigationId/customer-churn-follow-ups` accepts
exactly `{ "investigationId": "august-churn", "action": "get_customer_churn_rate" }`
with the completed MRR-decline parent's bearer token. Month and customer scope
are inherited and cannot be overridden. Unknown fields return `400`; invalid
parents return `422`; reused child IDs return `409`. Success returns `201`
with a retained child record and separate token. Missing or invalid metric
evidence returns a retained `422 blocked` child. The child's record, answer,
and evidence use the existing authenticated GET routes. A completed answer
includes churned and starting customer counts, nullable rate, two query IDs,
and linked calculation evidence; retained reads validate it without analytics.

### Country comparison

`POST /v1/investigations/:investigationId/country-follow-ups` authenticates with
the completed MRR-decline parent's bearer token and accepts exactly one input
mode, plus a new opaque child `investigationId`:

```json
{
  "investigationId": "august-countries",
  "action": "breakdown_mrr_by_country"
}
```

Alternatively, provide `question: "Break that down by country"` instead of
`action`. Matching is case-insensitive, trims outer whitespace and permits one
terminal period, exclamation mark or question mark. Unmatched wording returns
`422 unsupported`; no constraints are discarded. Unknown fields or both/neither
input modes return `400 invalid_request`. No caller-provided month or scope is
accepted. Authentication failures use the existing `401`/`404` outcomes.
Non-completed parents, child parents or insufficient parent evidence return
`422 invalid_parent`. Reused child IDs return `409 conflict`.

Success returns `201 completed`, or `422 blocked`, with `record`, `accessToken`
and `warnings`, validated by `countryFollowUpResponseSchema`. The child record
includes `parentInvestigationId`, kind `mrr_country_follow_up`, inherited scope,
its two-step plan, evidence IDs, warnings and terminal state. Existing record,
answer and evidence GET routes accept the child's token. Parent and child tokens
are not interchangeable. Records use the existing JSON persistence table; no
migration is required.

### Customer drill-down

`POST /v1/investigations/:id/customer-follow-ups` requires the completed country
comparison's bearer token and a strict JSON body
`{ "investigationId": "opaque-child-id", "country": "DE" }`. `country: null`
selects an existing unassigned row. Dates, scope, filters and question text are
not accepted. Only country comparisons can parent this one additional level.

Responses are `201 completed` or `422 blocked`, with a retained
`customerFollowUpRecordSchema`, separate `accessToken` and warnings. A blocked
child has no answer. Invalid bodies or unknown countries return `400`;
unsupported parent kinds/states return `422 invalid_parent`; reused child IDs
return `409 conflict`. Missing authentication returns `401`, and unknown IDs or
incorrect tokens return `404`, before reservation or execution.

The existing authenticated record, answer and evidence routes support customer
children. Answers validate the retained country snapshot and the new customer
queries/calculation, including exact totals and customer scope. Invalid evidence
returns `422 answer_unavailable`. Reads require only app persistence, including
after restart. Storage uses the existing JSON record/evidence columns; no SQL
schema migration is needed, and existing records remain readable.

### Cross-source context

See the [cross-source contract](cross-source-investigation-contract.md).

## Errors and limits

Missing tokens return `401`; unknown IDs, missing evidence, and invalid tokens
return indistinguishable `404` responses. Scope mismatch returns `403` only
after valid token authentication. JSON request bodies are limited to 16 KiB.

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
