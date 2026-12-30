# Executive question contract

## Goal

Convert a question into a bounded, reviewable investigation request. When the
wording is ambiguous, ask instead of guessing.

## Current behavior

### New questions

`POST /v1/investigations/resolve-question` reads an English question of 1–1000
characters, sent as `{ "question": "..." }`. Nothing runs and nothing is stored; an
investigation needs a separate request. Question text never enters the logs. Fixed
rules read first, and the same question on the same data and date always reads the
same way. A model, when one is connected, [helps with words they do not
know](#what-a-model-may-decide).

**Every word must be understood.** A word the reader cannot use is named in the reply,
never dropped. Replies have one of three statuses:

| Status                   | Meaning                                         | Contents                                                                                        |
| ------------------------ | ----------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `resolved`               | The whole question fits one investigation       | Month, named customers, at most one follow-up, and whether the rules or a model chose the topic |
| `clarification_required` | It has more than one meaning, or lacks a detail | What to clarify, and up to five questions that say it                                           |
| `unsupported`            | Part of it cannot be answered                   | Which part, and up to five questions that can be                                                |

Every question offered resolves when sent back. A malformed request returns `400`,
and a user without any customers gets `403`.

#### What is understood

| Part      | Supported                                                                                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Metric    | MRR, also as “recurring revenue”, and customer churn. A change in or loss from a named customer means MRR                                                                |
| Month     | “August 2026”, “Aug 2026”, `2026-08`, `08/2026`, “this month”, and “last month” in UTC. The month before may be named as the comparison                                  |
| Customers | Full names and IDs among those the user may see. None means all of them                                                                                                  |
| Follow-up | The share of customers who left, the countries behind the change, or [reasons](../architecture/investigation-contract.md#cross-source): any, support and usage, or price |

#### What is asked

- **Year.** A month without a year is never guessed. The years with data are offered.
- **Month.** A missing or invalid month, or one without
  [enough data](../architecture/investigation-contract.md#routes), is asked for.
- **Segment.** “Which segment” names no dimension, so the available breakdowns are offered.
- **Customer.** A shortened name is never matched silently, even when only one fits.
- **Revenue.** Total revenue is not available, so MRR is offered.
- **Two topics.** One question covers one follow-up.

#### What is refused

- Metrics that are not calculated, such as ARR or retention. MRR and churn are offered.
- Why or how churn changed. Its rate, and the reasons customers left, are offered.
- One country, or a breakdown by plan, region, industry, or company size. The country
  comparison is offered.
- Quarters, years, and comparisons with any other month.
- Anything else, including instructions and SQL.

#### What a model may decide

Only the topic: MRR change, churn, countries, reasons, support and usage, or pricing. It
is asked once, for at most eight seconds, and only when the rules refuse a question over
words they do not know, or find no metric in it.

- **Kept from it.** Customer names the user may see are replaced with `[customer]`. The
  rest of the question goes to the provider, whose terms then apply.
- **Still decided by the rules.** The month, the customers, and every other refusal or
  request to clarify.
- **Never asked.** A question whose unknown words include a number, a word that narrows
  or excludes, such as “except” or “since”, or a capital that suggests a name.
- **Refused.** A reply that names no topic, says the topic does not cover the whole
  question, or breaks the format. The answer of the rules then stands, as it does when
  the model fails.
- **Shown.** The reply lists the unknown words, and the page says that a model matched
  the question because of them.
- **Out of budget.** When today's [model calls](../architecture/README.md#limits) are used
  up, the rules answer alone. The reply has `modelBudgetSpent`, and the page says so.

A customer the user may not see gets the same reply as one that does not exist.

The [web interface](../architecture/executive-web-contract.md#scope) shows what was read
before anything runs.

### Follow-ups

A completed MRR-decline investigation supports “Break that down by
country” and “Compare Germany with the UK” through the authenticated [follow-up endpoint](../architecture/investigation-contract.md#follow-up), with an optional
single terminal `.`, `!` or `?`, case-insensitive and outer whitespace trimmed.
It executes both months at the parent's exact customer scope. The standalone
question resolver remains for new investigations and does not infer parent
context. The web interface uses a named country action instead of a phrase field.
Additional dates, customer/country filters, other metrics, combined dimensions
and all unmatched wording return `unsupported` without running tools. Requests
needing a changed scope require a new investigation.

The Germany/UK phrase executes the retained complete country comparison and shows
both countries within that table; it introduces no country permission filter.
The UI's country actions select a retained row for the bounded account drill-down.
Cross-source questions use dedicated actions specified in the
[investigation contract](../architecture/investigation-contract.md#cross-source).
They do not add general conversational resolution or scope inference.
