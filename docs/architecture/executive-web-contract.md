# Executive web contract

## Scope

`apps/web` is a React/Vite interface for the MRR investigation API. It formats
trusted values and calculates no metrics. Routes are explicit API paths; there is no
filesystem URL routing.

A question can be typed, or built from the sentence below it: “Why did MRR change in
_month_ for _customers_?”

- **Reading.** The API [reads](../discovery/question-contract.md#new-questions) a typed
  question, and the sentence then shows the month, customers, and follow-up it was read
  as. It says when a model chose the topic, and over which words. Nothing runs until the
  user selects Investigate, and each part can be changed first.
- **Clarifying.** A question that is unclear or cannot be fully answered gets the
  reason and questions to ask instead. The sentence stays as it was.
- **Follow-up.** One that the question asked for runs after the answer, as the first step
  of the path. Reasons are skipped when no customer lost MRR.
- **Months.** The latest month that can be investigated is chosen first. A month
  without complete data, or without a complete month before it, is listed but cannot
  be chosen. The API still decides, and a blocked month is explained.
- **Customers.** A picker finds customers by name or ID and accepts at most 50. No
  selection means every customer the user may see, and it lists only those.
- Both come from [`GET /v1/investigation-options`](investigation-contract.md#routes)
  at sign-in. A user without any customers cannot continue, and is told why.
- Each submission uses a new investigation identifier. Follow-ups use the stored
  scope, never the controls.

## Layout and disclosure

The result opens with the answer as its headline, then both totals and the largest
loss, the movement chart, a table of the customers behind the losses, what is still
unknown, and the recommended next step. The trend, plans, and context come after.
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
disclosures so they remain inspectable without crowding the result. Thin rules separate result
sections.
Fixture and source provenance remain in their records.
It shows the resolved month, previous-month comparison, and customer scope.
Figures and citations open the authenticated evidence route. Retrieved document excerpts use a
safe Markdown subset; raw HTML is never interpreted, and a copy control places
the verbatim Markdown excerpt on the clipboard.

A username and password sign-in obtains an eight-hour server session. The page supports sign-out; resolved customer scope is shown with each answer. The session token lives only in page memory. It never enters URLs or browser
storage. Sign-out also ends the session on the server.

On a [demo](access-contract.md#demo-visits), the sign-in page first offers “Try the demo”.
It says that the data is synthetic, how long questions are kept, that a reload starts
again, and that an AI provider may receive what is typed.

Only the latest evidence request may update the trail. Reads use
`no-store`; the API also marks responses `no-store`.

## Links and history

Each completed investigation has its own address, `#/investigations/<id>`. The part
after `#` is not sent to the web server. Back and Forward move between
investigations. A reload needs a new sign-in, then opens the address again.

Opening an address reads the stored answer and rebuilds the path from the stored
follow-ups. No tool or model runs. An address that does not exist, or that the user
may not open, gets one message for both. Sign-out removes the address and everything
on the page.

“Past investigations” lists the user's saved ones from the server, with a search by
month or customer. “Share” explains who will be able to read the investigation,
copies its link, and can stop sharing. Someone reading a shared investigation is told
so, and is not offered follow-ups. See
[ownership and sharing](access-contract.md#ownership-and-sharing).

## Evidence trail

Selecting a figure shows, in order: the sentence it belongs to, the stored values
it was calculated from, the queries that read them, and the source records. The
figure is highlighted at every step where it appears. The browser formats stored
values and calculates none. Evidence without stored records names its source only.
Evidence IDs, scope, and raw values are under “Technical details”.

From 1041 px the trail sits beside the answer, and the headline's trail is open from
the start. On narrower screens it opens as a sheet, and the page behind it cannot be
reached until it closes. Focus moves to the trail when a figure is selected, and
returns to the figure on Close or Escape.

## Charts and investigation trail

**Movement.** Losses extend left and gains right from one zero line, on one scale,
each with a sign, a label, and a color. The net change closes the chart. Monthly
totals are left out because they would hide the changes.

**Trend.** One line shows month-end MRR up to the investigated month, for the same
customers, at most 24 months. Its first, highest, and latest values are labeled, and
it breaks where a month has no complete data. Its scale does not start at zero, which
the full table of months says. An answer without a usable trend omits it.

Completed answers show a current-month MRR-by-plan bar chart with EUR labels,
resolved scope, an accessible value table, and an authenticated source citation.
The browser formats trusted cents and scales bars; it calculates no metric.
Incomplete breakdowns label unassigned MRR separately and cannot imply complete
coverage. Missing chart evidence shows an unavailable message without hiding the
executive answer. Empty named rows show an explicit no-plan-data outcome.

A keyboard-operable “How this answer was generated” disclosure shows the
recorded plan, terminal outcome, and supporting cited evidence. It is
a retained plan, not execution timing or live progress. It uses the creation
response's validated record and the answer's cited evidence; opening it runs no
tools. The trail follows the active answer, including one opened from history.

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
  not prove a cause. When one was, a table lists each thing it proposed, whether it was
  accepted, and why the rest was rejected. See the
  [investigation contract](investigation-contract.md#cross-source).

## Deployment and failures

Local Vite development proxies `/v1` to the fixed separate Node API
at `http://127.0.0.1:3001`. Elsewhere the API
[serves the built page](README.md#hosting) from its own address; Vite's development
server is not a production backend. No upstream destination is accepted from browser input.

Submission and evidence loading states are announced. Invalid form scope,
blocked evidence, unavailable services, and failed evidence reads have visible
outcomes that allow retry. Inputs and citations support keyboard use and narrow
screens. The interface does not expose a synthetic-data badge; the data and
evidence records retain their synthetic provenance.

Future interface work is defined in the [project plan](../plan.md).
