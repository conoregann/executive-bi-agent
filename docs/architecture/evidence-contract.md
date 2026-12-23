# Evidence contract

Every material statement in an answer traces to evidence stored with its
investigation. Evidence never changes after the investigation ends, and is kept
apart from generated text.

## Evidence item

| Field         | Meaning                                                                         |
| ------------- | ------------------------------------------------------------------------------- |
| `evidenceId`  | Identifier, unique within its investigation                                     |
| `type`        | `metric_query`, `calculation`, or `document_chunk`                              |
| `source`      | System or dataset name                                                          |
| `sourceRef`   | Query, calculation, or document excerpt identifier                              |
| `observedAt`  | Reporting month, or when the source fact occurred                               |
| `retrievedAt` | When this item was gathered                                                     |
| `scope`       | What was read: period, filters, customers, and `sourceStatus`, where they apply |
| `content`     | The supporting values or excerpt                                                |
| `freshness`   | When the source was last updated                                                |
| `integrity`   | `valid`, `warning` for usable evidence with a gap, or `invalid`                 |

A `calculation` names its formula and the evidence it used. Operational records
use the type `metric_query`.

Metric evidence that lists customers gives each one's `customerId` and
`customerName`. The ID identifies the customer; the name is only for reading, and is
the one in use when the evidence was gathered. Evidence saved before names were kept
has only IDs.

The totals in a month comparison, and the ranked customer changes, also hold
`records`: the subscription rows they were read from, with each one's month,
customer, MRR, and cancellation date. A total's records add up to it. They follow
the same customer scope as the figure. Evidence saved before records were kept has
none.

## Evidence roles

A completed MRR, churn, country, or customer record stores `evidenceRoles`: the
evidence ID behind each part of its answer, assigned from the tool that returned
it. Cross-source records store the evidence IDs of each hypothesis instead.

An answer reads the item a role names and never searches for a replacement. A
role is a pointer, not proof: every read checks scope, period, integrity, input
links, and totals again. A missing or mismatched required role makes the answer
unavailable. A mismatched chart or document role removes only that part.

## Parent evidence

A follow-up stores only the evidence it gathered and links to its parent through
`parentInvestigationId`. Reading a follow-up also reads every investigation above
it; if one is missing or no longer matches, the answer is unavailable. Parent
evidence cannot support a cross-source hypothesis.

Country, customer, and cross-source answers return the parent evidence they rely
on as `parentEvidence`:

| Follow-up    | `parentEvidence`                       |
| ------------ | -------------------------------------- |
| Country      | The parent's previous and current MRR  |
| Customer     | All evidence of the country comparison |
| Cross-source | All evidence of the parent             |

Evidence IDs can repeat between investigations, so identify parent evidence by
`parentInvestigationId` and evidence ID together. The follow-up's evidence route
serves only its own evidence.

## Reads

Reading a record, answer, or evidence item runs no tool, query, or model, and
changes nothing. It works after a restart and without the analytics database.

Blocked records have no roles. Records saved before roles existed stay readable,
but their answers are unavailable. Country and customer follow-ups saved with
copies of their parent's evidence return `503`. In both cases, start a new
investigation.

## Operational records

CRM events, support events, and monthly active-user counts are synthetic. A read
covers the investigation's month and the one before, for the selected customers
only. A read that reaches 500 rows, or returns an invalid or out-of-scope row, is
unavailable.

Each source and month states its [coverage](../metrics/metric-catalog.md#source-coverage).
This separates two cases that look alike:

- **Nothing happened.** CRM or support has no record for a customer, and both
  months are `complete`. Absence is confirmed.
- **We do not know.** Coverage for either month is missing, incomplete,
  unavailable, or stale. Absence is not confirmed.

Usage always needs both monthly counts for a customer; with one missing, the
change is `null`, never zero. A record last updated before the investigated month
began is stale and lowers integrity to `warning`.

## Documents

Search returns excerpts from approved company documents, never conclusions.

- **Indexing.** A document has an ID, title, source, timestamps, content of at
  most 10,000 characters, optional customer tags, and a required
  [access policy](access-contract.md#documents). Duplicate or invalid documents
  are rejected. Content is split at paragraphs into excerpts of at most 1,200
  characters.
- **Searching.** A request has a `query`, optional `customerIds`, and a `limit`
  of 1–20 (default 5). Unknown fields are rejected. A customer search returns
  only documents tagged for one of those customers.
- **Ranking.** Excerpts are ordered by how many different query words they
  contain. Rank says nothing about strength of evidence or cause.
- **No match.** The result is empty with `no_matching_knowledge`. The search is
  not repeated or widened.

Investigations also drop documents dated outside their two months, so an answer
never cites something written later.
