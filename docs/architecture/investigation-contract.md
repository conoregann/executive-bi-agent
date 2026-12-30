# Investigation contract

An investigation answers one bounded question about recurring revenue with
evidence the reader can check. Code runs a fixed plan and calculates every
number. A model, when configured, may only suggest sources and hypotheses.

Related contracts: [evidence](evidence-contract.md), [access](access-contract.md),
and [metrics](../metrics/metric-catalog.md).

## Lifecycle

Every investigation runs on the shared engine. A definition supplies only what is
specific to it: its permitted parent, request, steps, and record. The engine:

1. rejects a parent the definition does not permit, then an invalid or
   unsupported request, before anything runs;
2. reserves the plan and its owner, so a used investigation ID conflicts before
   any evidence is gathered;
3. runs the steps, and treats a failure as unavailable data;
4. for a churn, country, or customer follow-up, rebuilds the answer from the
   evidence, and blocks the record if that fails;
5. stores one immutable `completed` or `blocked` record with its evidence.

A `blocked` record is kept with its warnings but never produces an answer.
An MRR-decline investigation decides for itself when it is blocked. A cross-source
one completes with whatever it could read. Both answers are checked when read. A reserved investigation that never
finished can be neither read nor reused.

## Routes

Every route requires a [session](access-contract.md#sessions). A hosted app may answer any
of them with `429`: see [limits](README.md#limits).

| Route                                             | Result                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `GET /v1/investigations`                          | The user's latest 100 completed MRR investigations, newest first                     |
| `POST /v1/investigations`                         | Starts an MRR-decline investigation                                                  |
| `POST /v1/investigations/:id/follow-ups`          | Continues a completed investigation                                                  |
| `GET /v1/investigations/:id/follow-ups`           | Every completed follow-up below it, in the order asked, and whether the user owns it |
| `PUT`, `DELETE /v1/investigations/:id/share`      | [Shares it](access-contract.md#ownership-and-sharing), or stops sharing              |
| `GET /v1/investigations/:id`                      | The record: plan, month, customer scope, status, and warnings                        |
| `GET /v1/investigations/:id/answer`               | The answer, or `422 answer_unavailable`                                              |
| `GET /v1/investigations/:id/evidence/:evidenceId` | One evidence item stored with that investigation                                     |
| `GET /v1/investigation-options`                   | The customers the user may see, and which months can be investigated                 |
| `POST /v1/investigations/resolve-question`        | A [question](../discovery/question-contract.md) as a request                         |

Request bodies are JSON of at most 16 KiB. Unknown fields are rejected.

### Start

```json
{
  "investigationId": "august-decline",
  "month": "2026-08-01",
  "permittedCustomerIds": ["cust_acme"]
}
```

`investigationId` has 1–100 letters, digits, hyphens, or underscores. `month` is
the first day of a calendar month. `permittedCustomerIds` is optional, holds 1–50
unique IDs, and [filters](access-contract.md#customer-scope) what the user may
already see; it grants nothing.

### Follow up

The body names a `kind` and a new `investigationId`, plus only the fields below.

| `kind`                     | Parent                             | Other fields                                                                                 |
| -------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------- |
| `customer_churn_follow_up` | MRR decline                        | None                                                                                         |
| `mrr_country_follow_up`    | MRR decline                        | Optional `question` in the [supported wording](../discovery/question-contract.md#follow-ups) |
| `mrr_customer_follow_up`   | Country comparison                 | `country`: one in the comparison, or `null` for unassigned MRR                               |
| `mrr_cross_source`         | MRR decline or customer drill-down | `question`: one of the three [listed below](#cross-source)                                   |

A follow-up inherits the month and customers of its parent exactly. It cannot
state, change, or widen them; a different scope needs a new investigation. The
parent never changes. Churn and cross-source results cannot be followed up.

### Responses

Starting and following up return the same shapes:

| Status            | HTTP  | Body                                                             |
| ----------------- | ----- | ---------------------------------------------------------------- |
| `completed`       | `201` | `record` and `warnings`                                          |
| `blocked`         | `422` | `record` and `warnings`, sometimes `error`                       |
| `invalid_request` | `400` | `error`                                                          |
| `unsupported`     | `422` | `error`                                                          |
| `invalid_parent`  | `422` | Nothing else; the parent is the wrong kind, blocked, or unusable |
| `conflict`        | `409` | `error`; the investigation ID is already used                    |

Only `completed` and `blocked` store anything. Access is checked before a
follow-up's body, so another user's investigation returns `404` whatever is sent.

## Investigations

### MRR decline

Explains one month's change against the month before, in at most six steps:

1. Compare MRR.
2. Reconcile new, expansion, contraction, and churned MRR.
3. Rank customer changes, largest loss first, and keep five. Losses become the
   drivers.
4. Break down MRR by plan.
5. Read month-end MRR for up to 24 months, for the same customers.
6. Search company documents for the customers with losses, and drop those dated
   outside the two months.

Steps 1–3 are required: missing, invalid, or unreconciled evidence stops the run
as `blocked`. Problems in steps 4 to 6 only add limitations. With no losses,
step 6 is skipped. Investigations saved before step 5 existed keep their five steps.

The answer holds these fields in order. It is rebuilt from stored evidence, calls
no model, and calculates no new metric:

1. `answer`: the change, such as “MRR fell €1,700 (40.5%) in August.” The percentage
   is left out when the earlier month had no MRR.
2. `summary`: both totals and the largest loss.
3. `drivers`: up to five losses, largest first, each with its customer and values.
   They are not a full decomposition. “Left” means no MRR at month end and “paid
   less” means lower MRR; neither proves a cancellation or a reason.
4. `unknowns`: questions the evidence leaves open, in plain words.
5. `context`: document excerpts copied word for word.
6. `limitations`: warnings, missing coverage, and that no cause is established.
7. `evidence`: every cited item, with its source and freshness.
8. `recommendedNextStep`: a review for Revenue operations. Nothing is done
   automatically.

The answer is unavailable if a stated change does not equal the difference between
its two totals.

It may add three charts, each citing its source: `chart`, this month's MRR by plan
with unassigned MRR shown separately; `waterfall`, the reconciled movement; and
`trend`, month-end MRR, which must end in the two totals the answer states. A chart whose evidence is unusable is left out, and the answer stays available.

### Customer churn

Calculates [customer churn rate](../metrics/metric-catalog.md#customer_churn_rate)
for the parent's month and customers. The answer shows the churned and starting
customer counts, the rate, and its evidence. With no starting customers the rate
is `null` with a warning.

### Country comparison

Compares both months by country. Both totals must equal the parent's. The answer
lists each country's MRR and change, largest loss first, with MRR that has no
country in its own `null` row. A change can come from a customer moving country,
so it is never called churn or acquisition.

### Customer drill-down

Names the customers behind one country's change. Totals must equal that country's
row in the parent. The answer gives every customer's contribution, the five
largest losses, total gains, and the remaining net movement.

### Cross-source

Adds CRM, support, usage, and document context for up to five customers with the
largest losses in the parent. It accepts these questions only:

| Question                                                          | Sources it may read            |
| ----------------------------------------------------------------- | ------------------------------ |
| `Investigate revenue losses across sources`                       | CRM, support, usage, documents |
| `Did those accounts have support escalations or declining usage?` | Support, usage                 |
| `What evidence supports a pricing-related explanation?`           | CRM, documents                 |

Documents are searched only when CRM is read. Missing context becomes a warning
and never changes the parent's metrics. The [evidence contract](evidence-contract.md#operational-records)
defines when a source counts as missing or stale.

## Model use

Only cross-source investigations use a model; it may also help
[read a question](../discovery/question-contract.md#what-a-model-may-decide). The [README](../../README.md)
shows how to connect one. Without one, `modelStatus` is `disabled` and every
approved source is read.

- **Planning.** Before the plan is reserved, the model picks from the sources
  approved for that question. A reused ID therefore still costs one planning call.
- **Failed planning.** After a failed, malformed, disallowed, or late choice, every
  approved source is read, as without a model. `planner` is `unavailable`, a warning
  says `model_plan_unavailable`, and the page says it in words. The model is not
  asked for hypotheses, so `modelStatus` is `unavailable` too.
- **Synthesis.** The model may propose up to three hypotheses, of type pricing,
  support, or usage, that cite evidence from this investigation.
- **Validation.** The application drops a hypothesis that cites unknown, stale,
  or incomplete evidence, or that no matching record supports. A record dated after
  the customer's last subscription was cancelled does not count. A warning names
  each one. `modelStatus` is `completed` if any survive or none were proposed,
  and `unavailable` if all fail.
- **Conflicts.** To each hypothesis kept, the application adds as evidence against it
  every valid source it read that reports another reason for any customer in the
  follow-up: a pricing objection, a budget freeze, or an escalation. A source that the
  question does not approve is not read, so a conflict there stays unseen. Cancellation
  dates cover only the customers ranked in the first answer.
- **Review.** `modelReview` stores the sources and hypotheses proposed, and a reason
  for each refusal. The page shows them all. A malformed reply is recorded as refused,
  but its content is not kept, because it could say anything. An answer whose review
  and hypotheses disagree, once conflicts are added, is not shown. Without a model there is no review.
- **Limits.** Planning, sources, and synthesis share a 30-second deadline and at
  most four source reads. Planning may use half of that time. If synthesis fails, the observed evidence is kept.

A model never chooses customers, dates, SQL, numbers, or permissions, and
everything it reads is treated as data, not instructions. A provider failure
never switches to the other provider.

## Claims

- Every number cites metric evidence, and every contextual statement cites a
  document or operational record.
- Drivers are ranked by calculated contribution, never by model confidence.
- Context and hypotheses describe correlation. No answer states a cause.
- Missing data and conflicts appear beside the answer.
