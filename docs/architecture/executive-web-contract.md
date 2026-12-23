# Executive web contract

## Scope

`apps/web` is a React/Vite interface for the existing structured synthetic
MRR-decline API. It accepts structured month and customer inputs and calculates no
metrics. The bounded question resolver remains an API capability; it is not part
of the web form. Routes are explicit API paths; there is no filesystem URL routing.

The form accepts a reporting month and an optional comma-separated list of at
most 50 unique customer IDs. Empty scope means all customers granted to the signed-in user. June–August 2026 are available in the synthetic
dataset; May lacks source coverage and produces a blocked outcome. Each
submission uses a new investigation identifier.

The form has one investigation action. The redundant optional question helper
and country phrase input are not exposed. Follow-ups use named actions against
the retained parent scope.

## Layout and disclosure

The result opens with the answer as its headline, then both totals and the largest
loss, a table of the customers behind the losses, what is still unknown, and the
recommended next step. Charts, context, and follow-ups come after.
The reporting month, comparison, and customer scope are labeled above the headline.
Amounts read `€1,670`; losses have a minus sign and changes in tables a plus or
minus sign. Each customer's name is shown with its ID.
Every figure with evidence is a button with a dotted underline that opens its
[trail](#evidence-trail). Document excerpts keep a “Sources” disclosure; chart values, operational records,
model execution details, source inventory, and the retained plan are expandable.
Hypotheses and their uncertainty remain visible with coverage warnings.
Copy controls sit on their own line below full-width document excerpts, copy
verbatim Markdown, and reset success or failure feedback after two seconds.
The trusted churn percentage is emphasized beside its cohort counts.

## Answers and evidence

The interface validates responses with shared schemas and shows their wording
unchanged. Limitations, source inventory, and the retained plan use keyboard-operable
disclosures so they remain inspectable without crowding the result. The header
uses plain MRR language without company branding or a dataset badge. The request
panel sits to the left of a continuous result surface on desktop. A keyboard
operable control in the header hides the panel fully and restores it without clearing form
state; collapsed inputs are not focusable. On narrow screens the request comes
first. Thin rules separate result sections.
Fixture and source provenance remain in their records.
It shows the resolved month, previous-month comparison, and customer scope.
Figures and citations open the authenticated evidence route. Retrieved document excerpts use a
safe Markdown subset; raw HTML is never interpreted, and a copy control places
the verbatim Markdown excerpt on the clipboard.

A username and password sign-in obtains an eight-hour server session. The page supports sign-out; resolved customer scope is shown with each answer. The session token lives only in page memory. It never enters URLs or browser
storage. Reloading and sign-out clear access and recent history; sign-out also ends the session on the server. The sidebar provides
searchable history for the latest 20 completed investigations in the current
page session. Reopening restores the retained answer, completed follow-up results,
and their evidence without rerunning tools. A new submission
replaces the active result and leaves completed investigations in that session
history. History is not persisted to browser storage or available after reload.
Only the latest evidence request may update the trail. Reads use
`no-store`; the API also marks responses `no-store`.

## Evidence trail

Selecting a figure shows, in order: the sentence it belongs to, the stored values
it was calculated from, the queries that read them, and the source records. The
figure is highlighted at every step where it appears. The browser formats stored
values and calculates none. Evidence without stored records names its source only.
Evidence IDs, scope, and raw values are under “Technical details”.

From 1280 px the trail sits beside the answer, and the headline's trail is open from
the start. On narrower screens it opens as a sheet, and the page behind it cannot be
reached until it closes. Focus moves to the trail when a figure is selected, and
returns to the figure on Close or Escape.

## Charts and investigation trail

Completed answers show a reconciled revenue-movement waterfall with a labeled EUR
value axis, movement values, connecting balances, a value table, and evidence
inspection.

Completed answers show a current-month MRR-by-plan bar chart with EUR labels,
resolved scope, an accessible value table, and an authenticated source citation.
The browser formats trusted cents and scales bars; it calculates no metric.
Incomplete breakdowns label unassigned MRR separately and cannot imply complete
coverage. Missing chart evidence shows an unavailable message without hiding the
executive answer. Empty named rows show an explicit no-plan-data outcome.

A keyboard-operable “How this answer was generated” disclosure shows the
recorded five-step plan, terminal outcome, and supporting cited evidence. It is
a retained plan, not execution timing or live progress. It uses the creation
response's validated record and the answer's cited evidence; opening it runs no
tools. The trail follows the active answer, including when reopened from session history.

## Follow-ups

Follow-ups are offered as questions under the finding they extend. Answers appear in
place as connected steps, in the order asked, after the customer table.

| Asked from            | Questions                                                                 |
| --------------------- | ------------------------------------------------------------------------- |
| The answer            | Why customers left or paid less, which countries changed, what share left |
| A country             | Who is behind its change                                                  |
| A country's customers | Why those customers left or paid less                                     |
| Reasons               | Support and usage, or pricing, for the same customers                     |

- **Scope.** A question uses the investigation it was asked from, never the form or
  whichever step is open. Reasons are offered only when customers lost MRR.
- **Steps.** A step shows its question, then its finding as the heading. A question
  answered from a finding is not offered there again; one that failed is.
- **Replacing.** There is one step of each kind. Asking again replaces it and every
  step asked from it, and leaves the others.
- **Path.** An overview under the headline lists the steps and moves to any of them.
- **Focus.** Asking moves focus to the new step. Reopening from history restores the
  path without running anything or moving focus.
- **Failures.** Progress, blocked results, and failures are announced in the step. A
  blocked step names its stored investigation and shows no values.

Each figure opens its trail, including the parent evidence it relies on.

- **Share of customers.** The number that left, the number paying before, and the
  rate. With no customers before, the rate is unavailable.
- **Countries.** Both months and the change, largest fall first. Countries without a
  change are hidden until asked for. MRR without a country has its own row. A
  customer moving country is never called churn or acquisition.
- **Customers in a country.** The five largest losses, all gains, the remaining
  losses, and the country's totals.
- **Reasons.** CRM, support, and usage records, document excerpts, coverage, and any
  tentative hypotheses. The step says whether a model was used and that records do
  not prove a cause. See the
  [investigation contract](investigation-contract.md#cross-source).

## Deployment and failures

Local Vite development proxies `/v1/sessions` and `/v1/investigations` to the fixed separate Node API
at `http://127.0.0.1:3001`. Production hosting must serve the built assets and
proxy those same prefixes to the API; Vite's development server is not a production
backend. No upstream destination is accepted from browser input.

Submission and evidence loading states are announced. Invalid form scope,
blocked evidence, unavailable services, and failed evidence reads have visible
outcomes that allow retry. Inputs and citations support keyboard use and narrow
screens. The interface does not expose a synthetic-data badge; the data and
evidence records retain their synthetic provenance.

Future interface work is defined in the [project plan](../plan.md).
