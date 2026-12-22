# Executive question contract

## Goal

Convert a question into a bounded, reviewable investigation request. When the
wording is ambiguous, ask instead of guessing.

## Current behavior

### New questions

The current resolver supports a bounded English MRR-decline grammar:
“Why did MRR fall in August 2026?”, ISO months such as `2026-08`, and
“Why did MRR drop last month?”. `monthly recurring revenue` is an alias;
fall, drop, decline, decrease and their supported past forms are accepted.
Matching is case-insensitive. It does not use an LLM, calculate metrics, run SQL,
or execute investigation tools.

`POST /v1/investigations/resolve-question` accepts only `{ "question": "..." }`
with 1–1000 trimmed characters and the existing 16 KiB JSON limit. It returns
`200` with a typed `resolved`, `clarification_required`, or `unsupported` result;
malformed requests return `400`. A resolved result includes original trimmed
wording, `metric: mrr`, a first-of-month `month`, `comparison: previous_period`,
and `responseMode: investigation`. No record is created.

Named months require an explicit year. “Last month” uses the server request-time
UTC calendar, including year rollover. No active-investigation year is inferred.
The resolver does not check data availability; the existing investigation returns
a retained blocked outcome when comparison evidence is missing.

All unmatched wording is rejected without silently dropping constraints. Other
metrics, dimensions, country/plan/customer filters in prose, custom comparisons,
quarters, and general conversational follow-ups remain unsupported. Customer scope stays
in the separate explicit form field. The web interface uses the structured
month/customer form directly and does not expose the optional resolver helper.
The resolver remains available to API clients. Question text is not persisted
as investigation evidence or used as authorization.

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
