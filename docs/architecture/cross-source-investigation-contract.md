# Cross-source investigation contract

## Purpose

This synthetic capability extends a completed MRR investigation or customer
contribution drill-down. Required MRR comparison and reconciliation are validated
from retained evidence before contextual tools run. No new metric, generated SQL,
account-health score, or causal conclusion is exposed.

## Request and scope

A [follow-up](api-mrr-decline-contract.md#follow-ups) of kind `mrr_cross_source`
requires ownership of the parent and a new `investigationId`. Its strict `question` accepts:

- `Investigate revenue losses across sources`
- `Did those accounts have support escalations or declining usage?`
- `What evidence supports a pricing-related explanation?`

Month and permissions inherit exactly. Operational customer scope narrows to the
retained largest losses, at most five. Other questions and scope overrides are
rejected before tools; changed scope requires a new investigation. Cross-source
children cannot parent further investigations. Each child has its own
plan, terminal record and
[link to its parent](evidence-contract.md#parent-evidence). Parent evidence cannot
support a hypothesis. A user who may no longer read a parent document cannot read
the child.
Authenticated record, answer and evidence reads survive restart without source
queries or model execution. The parent is unchanged.

## Operational records

Operational records are explicitly synthetic. A reproducible generator covers
June–August 2026 for the stable subscription customer IDs. Source grain is one
CRM event, support event or monthly usage summary per record ID. Money remains
in the metric package; usage counts are source observations. Fixed PostgreSQL
queries read `analytics.operational_records` and explicit source/month status in
`analytics.operational_coverage`, derived from raw records, using the existing dedicated read-only connection, its five-second
statement timeout, bound customer/date parameters and a 500-row ceiling. Invalid
or truncated results are unavailable, without fixture fallback. An empty CRM or
support result confirms no recorded event for a permitted customer only when both
source months are marked `complete`; absent or partial coverage leaves absence
unconfirmed. Usage requires both monthly customer observations even when source
coverage is complete. Evidence retains status, freshness, missing coverage and
confirmed absence separately.

## Model configuration and limits

The optional OpenAI Responses adapter uses structured outputs with `store:false`.
Set both `OPENAI_API_KEY` and `OPENAI_INVESTIGATION_MODEL` to enable it; otherwise
approved deterministic source selection remains usable and is labelled disabled.
Alternatively, set `GEMINI_API_KEY` to select the Gemini generate-content adapter;
`GEMINI_INVESTIGATION_MODEL` defaults to `gemini-3.8-flash`. Gemini wins when both
keys exist unless `INVESTIGATION_MODEL_PROVIDER=openai` is explicit. An explicit
`gemini` selection without a key remains disabled; an unknown provider prevents
startup. The Gemini key is sent only in an API header. Safety refusals, incomplete
candidates, malformed JSON and provider errors produce the same safe failures;
provider errors never trigger a silent fallback to another provider.
An injected adapter supports deterministic tests. The model proposes only source
names and hypothesis categories with evidence references. The application checks
unique tools against question-specific approvals, caps contextual tools at four
(including knowledge), and enforces a thirty-second contextual deadline. No model
selects customers, dates, SQL, numerical values or permissions. Approved plans are
reserved before source execution. Malformed or failed planning retains a blocked
child; failed synthesis retains observed evidence with an explicit limitation.

## Synthesis

Synthesis accepts only tentative pricing, support or usage hypotheses backed by
matching operational facts. Unknown citations, stale evidence and explanations
without matching facts are rejected per hypothesis. Valid hypotheses remain available when
other hypotheses fail evidence validation; the retained warnings describe each
rejection and label partial synthesis. `modelStatus: completed` means accepted
hypotheses passed validation (or the model proposed none), not that every proposal
was accepted. If every proposed hypothesis is rejected, synthesis remains
`unavailable`. Malformed responses still fail as a whole. No evidence-integrity
restriction is relaxed, including for contradictory citations. Numerical
observations and documents are displayed from structured source results and cited excerpts. Retrieved content is untrusted
input. Coverage, freshness, conflicts and unconfirmed causality remain visible,
even when the model omits them. Missing contextual evidence does not replace or
block valid retained metrics.

## Synthetic counterexamples

The synthetic counterexamples include declining usage without churn, churn with
no retrieved support history, a stale CRM/usage source, missing account events,
and budget-freeze CRM context conflicting with a pricing narrative. The dataset
is intentionally small; it is not the full fictional company's account history.
