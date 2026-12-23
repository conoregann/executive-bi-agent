# Metric catalog

This is the contract for every metric: its definition, the operations that
calculate it, and when a result may be used. Each metric listed here is
implemented in `packages/metrics`. A new one needs a definition, an owner, tests,
and evaluation cases before it is exposed; the [plan](../plan.md) lists what comes
next.

## Conventions

- Money is stored and calculated in integer EUR cents, then formatted for display.
- A `month` is the first UTC day of a calendar month, written `YYYY-MM-01`.
- A comparison always uses the month immediately before.
- Dimensions are captured per customer at the start of each month. Later changes
  to a customer never change an earlier month, and all of a customer's
  subscriptions in a month share the same dimensions.
- Every metric is calculated from `analytics.subscription_month`.

## Source model

`analytics.subscription_month` has one row per `subscription_id` and reporting `month` with:

| Field                                                   | Meaning                                                              |
| ------------------------------------------------------- | -------------------------------------------------------------------- |
| `customer_id`                                           | Canonical customer identifier                                        |
| `subscription_id`                                       | Subscription lifecycle identifier                                    |
| `month`                                                 | First UTC day of the reporting month                                 |
| `mrr_eur_cents`                                         | End-of-month contracted MRR in EUR cents; zero when inactive         |
| `is_active_at_month_end`                                | Whether the subscription is active at the final instant of the month |
| `cancelled_at`                                          | Cancellation timestamp, if any                                       |
| `plan`, `country`, `region`, `industry`, `company_size` | Conformed reporting dimensions                                       |

Only subscriptions with `is_active_at_month_end = true` contribute to end-of-month MRR. A customer can have multiple active subscriptions; customer MRR is their sum.

### Source coverage

Every month has an explicit coverage status with a freshness time: `complete`,
`incomplete`, `unavailable`, or `stale`. Only a `complete` month can be used;
anything else returns `data_unavailable` with the status as evidence. A complete
month without rows is zero. A month without a coverage status is `unavailable`,
never zero.

Malformed or duplicate rows, and conflicting dimensions for one customer in a
month, are rejected before anything is calculated.

## Metrics

### `mrr`

| Attribute          | Contract                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------- |
| Definition         | End-of-period monthly recurring revenue from active subscriptions.                        |
| Formula            | `SUM(mrr_eur_cents WHERE is_active_at_month_end)`                                         |
| Grain              | Calendar month; may be grouped by approved customer dimensions.                           |
| Allowed dimensions | `plan`, `country`, `region`, `industry`, `company_size`                                   |
| Filters            | Any allowed dimension and explicit customer ID list.                                      |
| Excludes           | One-time charges, taxes, refunds, payment attempts, pipeline, and inactive subscriptions. |
| Freshness target   | Complete by 08:00 UTC on the following day for synthetic data.                            |
| Owner              | Finance Analytics.                                                                        |

### `mrr_change`

| Attribute  | Contract                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------- |
| Definition | Absolute and percentage change in MRR between a current and comparison month.                                         |
| Formula    | `current_mrr - comparison_mrr`; percentage is `change / comparison_mrr` when comparison MRR is non-zero.              |
| Grain      | A pair of calendar months at the same filter scope.                                                                   |
| Output     | `current_value`, `comparison_value`, `absolute_change`, `percent_change`; percentage is `null` when baseline is zero. |
| Owner      | Finance Analytics.                                                                                                    |

### `new_mrr`

| Attribute  | Contract                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------- |
| Definition | Current-month MRR from customers with zero MRR in the prior month and positive MRR in the current month. |
| Formula    | Sum current customer MRR where `prior_customer_mrr = 0` and `current_customer_mrr > 0`.                  |
| Grain      | Calendar month; customer-level classification before aggregation.                                        |
| Excludes   | MRR from an existing customer that adds another subscription.                                            |
| Owner      | Finance Analytics.                                                                                       |

### `expansion_mrr`

| Attribute  | Contract                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------- |
| Definition | Positive MRR increase from customers active in both months.                                     |
| Formula    | Sum `current_customer_mrr - prior_customer_mrr` where both are positive and current is greater. |
| Grain      | Calendar month; customer-level classification before aggregation.                               |
| Owner      | Finance Analytics.                                                                              |

### `contraction_mrr`

| Attribute  | Contract                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Definition | Absolute MRR reduction from customers active in both months.                                                                    |
| Formula    | Sum `prior_customer_mrr - current_customer_mrr` where both are positive and current is lower. Report as a positive loss amount. |
| Grain      | Calendar month; customer-level classification before aggregation.                                                               |
| Owner      | Finance Analytics.                                                                                                              |

### `churned_mrr`

| Attribute  | Contract                                                                                                                |
| ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| Definition | Prior-month MRR from customers with positive prior MRR and zero current MRR.                                            |
| Formula    | Sum prior customer MRR where `prior_customer_mrr > 0` and `current_customer_mrr = 0`. Report as a positive loss amount. |
| Grain      | Calendar month; customer-level classification before aggregation.                                                       |
| Excludes   | A subscription cancellation when the customer retains another active subscription.                                      |
| Owner      | Finance Analytics.                                                                                                      |

### `customer_churn_rate`

| Attribute  | Contract                                                                           |
| ---------- | ---------------------------------------------------------------------------------- |
| Definition | Share of customers with positive prior-month MRR that have zero current-month MRR. |
| Formula    | `count(churned customers) / count(customers with prior-month MRR > 0)`             |
| Grain      | Calendar month.                                                                    |
| Output     | Decimal ratio plus numerator and denominator.                                      |
| Caveat     | This is logo churn, not MRR churn.                                                 |
| Owner      | Finance Analytics.                                                                 |

## Rules

### Reconciliation

```text
current MRR = prior MRR + new MRR + expansion MRR - contraction MRR - churned MRR
```

This must hold to the cent for the customers requested. Otherwise the evidence is
`invalid` and the result must not be shown.

### Customer movement

A customer's subscriptions are added up before the change is classified, so
cancelling one of several subscriptions is not churn. A customer who returns after
a month at zero counts as `new`; reactivation has no separate label.

### Moving between segments

A customer who changes plan or country appears as a loss in one segment and a gain
in the other, although their own MRR may be unchanged. Movement and churn
therefore accept only customer ID filters and reject dimension filters. Country
results are changes in country totals, never churn or acquisition.

### Missing dimensions

MRR without a value for the requested dimension is reported as unassigned, with
`warning` evidence, and is never dropped or given to a named segment.

## Operations

| Operation                         | Returns                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------- |
| `getMrr`                          | MRR for one month                                                                                 |
| `compareMrr`                      | Both months, with the absolute and percentage change                                              |
| `getMrrTrend`                     | MRR at the end of up to 24 months to the requested one; `null` for a month without complete data  |
| `getMrrMovement`                  | New, expansion, contraction, and churned MRR, and whether they reconcile                          |
| `getCustomerMrrMovement`          | Changed customers and their classification; `limit` is 1–100, default 10                          |
| `breakdownMrr`                    | One month by one dimension, `groupBy`, largest first                                              |
| `createMrrBreakdownChart`         | A bar chart of a breakdown                                                                        |
| `getCustomerChurnRate`            | Churned customers, starting customers, and the rate                                               |
| `compareCountryMrr`               | Both months and the change for every country                                                      |
| `getCustomerCountryContributions` | Every customer's change within one `country`, five largest losses, total gains, and the remainder |

Changes are ordered from largest loss to largest gain, then by ID.
`createRetainedMrrWaterfall` lays out a stored, reconciled movement as a chart
without reading data, and returns nothing if the movement does not reconcile.

Each operation accepts a `month` and optional `filters`. Filters match exact
values of `plan`, `country`, `region`, `industry`, `companySize`, or a non-empty
list of `customerIds`. Movement, trend, churn, and customer contributions accept only
`customerIds`. An unknown field, a partial month, or a malformed value returns
`invalid_request` before any data is read. No operation accepts SQL.

## Results

Every result has a `status` of `ok`, `invalid_request`, or `data_unavailable`,
with [evidence](../architecture/evidence-contract.md) and warnings. A read returns
query evidence with its scope, freshness, source status, and metric definition
version. A calculated value also returns a `calculation` that names its formula
and inputs.

When the starting value is zero, a percentage or rate is `null` with a warning,
never zero.
