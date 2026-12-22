# Customer churn follow-up contract

## Request

A completed `mrr_decline` investigation may create one bounded
`customer_churn_rate` follow-up. Its [request](api-mrr-decline-contract.md#follow-ups) has only
the kind `customer_churn_follow_up` and a new `investigationId`. Ownership of the parent is checked
before reservation. The child inherits the exact month and permitted customer
IDs; request overrides are invalid. The child reserves a one-step plan, executes
the deterministic metric once, and retains its own record and evidence.

## Response

The response is `completed` with an answer only when two complete snapshots and
valid linked evidence exist. An unavailable month or invalid evidence retains a
`blocked` record without an answer. A zero starting cohort is completed with a
`null` rate and explicit warning. The answer returns numerator, denominator,
rate, two query IDs, a calculation ID and inspectable evidence. Retained reads
check scope, formula, cohort counts, rate and evidence links without querying
analytics. The parent remains unchanged; other users cannot read the child.
