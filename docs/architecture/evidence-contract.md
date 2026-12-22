# Evidence contract

## Principle

Every material statement in an executive answer must be traceable to one or more evidence items. Evidence is immutable for the duration of an investigation and is stored separately from generated prose.

## Evidence item

| Field          | Requirement                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `evidence_id`  | Immutable, opaque identifier.                                                                                       |
| `type`         | `metric_query`, `record`, `document_chunk`, or `calculation`.                                                       |
| `source`       | Human-readable system or dataset name.                                                                              |
| `source_ref`   | Query, record, document, or chunk identifier.                                                                       |
| `observed_at`  | When the source fact occurred, if applicable.                                                                       |
| `retrieved_at` | When this item was retrieved.                                                                                       |
| `scope`        | Period, filters, permissions, and grain used.                                                                       |
| `content`      | Minimal supporting values or excerpt; no unrelated sensitive content.                                               |
| `freshness`    | Source freshness timestamp and expectation.                                                                         |
| `sourceStatus` | For covered metric and operational sources: `complete`, `incomplete`, `unavailable`, or `stale`, retained in scope. |
| `integrity`    | `valid`, `warning`, or `invalid`.                                                                                   |

`calculation` evidence names its input evidence IDs and formula. It may not hide a transformation inside generated narrative.

## Evidence roles

A completed MRR, churn, country, or customer record stores `evidenceRoles`: the
evidence ID behind each part of its answer. Roles are assigned when the
investigation runs, from the tool that returned each item. Cross-source records
store the evidence IDs of each hypothesis instead.

An answer reads the item a role names and never searches for a replacement. A
role is a pointer, not proof: scope, period, integrity, input links, and totals
are still checked on every read. A missing or mismatched required role makes the
answer unavailable. A mismatched chart or document role removes only that chart
or excerpt.

## Parent evidence

A follow-up stores only the evidence it gathered. Its `parentInvestigationId`
links to the parent, whose stored record and evidence never change. Reading a
follow-up also reads every investigation above it; if one is missing or no longer
matches, the answer is unavailable.

Country, customer, and cross-source answers return the parent evidence they rely
on as `parentEvidence`, under the parent's own evidence IDs. An evidence ID is
unique only within its investigation, so identify parent evidence by
`parentInvestigationId` and evidence ID together. The follow-up's evidence route
serves only its own evidence.

| Follow-up    | `parentEvidence`                       |
| ------------ | -------------------------------------- |
| Country      | The parent's previous and current MRR  |
| Customer     | All evidence of the country comparison |
| Cross-source | All evidence of the parent             |

## Blocked and older records

Blocked records have no roles. Records saved before roles existed stay readable,
but their answers are unavailable. Country and customer follow-ups saved with
copies of their parent's evidence cannot be read, and requests for them return
`503`. In both cases, start a new investigation instead.

## Claim classes

| Class                | Example                                                    | Required support                                                |
| -------------------- | ---------------------------------------------------------- | --------------------------------------------------------------- |
| Observed metric fact | “August MRR was €1.2m.”                                    | Valid metric query.                                             |
| Derived comparison   | “MRR fell 8.4% month over month.”                          | Two metric values plus calculation evidence.                    |
| Driver               | “Enterprise churn accounted for 61% of the decrease.”      | Reconciled movement data plus calculation evidence.             |
| Context              | “A payment incident occurred August 14–16.”                | Dated incident record or document chunk.                        |
| Hypothesis           | “The incident may have contributed to conversion decline.” | Relevant facts plus explicit uncertainty; never causal wording. |
| Recommendation       | “Review the 12 affected accounts.”                         | Evidence-backed scope and a human owner.                        |

## Evidence strength

| Strength       | Meaning                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `high`         | Direct, valid, fresh, and reconciled evidence supports the claim.                                |
| `medium`       | Relevant direct evidence exists but has material coverage, freshness, or reconciliation caveats. |
| `low`          | Indirect or correlational evidence only; present as a hypothesis.                                |
| `insufficient` | No defensible claim may be made.                                                                 |

Strength is assessed per claim, not per answer. A metric result with incomplete dimensions can be high confidence for the total and medium confidence for the breakdown.

## Citation display

The current answer API returns citation IDs and an authenticated evidence-detail
route with source reference, resolved scope, freshness, and values or excerpt.
The web interface shows compact citations near the supported statement and opens
that evidence in a detail view. Sensitive record fields must be redacted according to the active permission scope before display.

## Invalid evidence

Do not use evidence when it is outside the permitted scope, fails integrity checks, is for the wrong period/grain, or has an unresolved reconciliation error. The response should say that evidence was unavailable rather than disclose why a protected source cannot be read.
