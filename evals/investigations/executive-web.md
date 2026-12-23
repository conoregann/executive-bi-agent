# Synthetic executive web acceptance cases

Contract: [Executive web](../../docs/architecture/executive-web-contract.md).
Executable coverage: `apps/web/test/browser.test.mjs`.

| Case   | Input / fixture                    | Expected outcome                                                                                                                         |
| ------ | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| WEB-01 | Synthetic August 2026, full scope  | Headline “MRR fell €1,700 (40.5%) in August”, then the customers behind it and what is unknown, before any chart; inspectable citations. |
| WEB-02 | Open metric citation               | Authenticated evidence details; no token in URL or browser storage. Missing session returns 401, another user's session returns 404.     |
| WEB-03 | Search the customer picker         | Finds customers by name or ID, by keyboard; lists only those the user may see.                                                           |
| WEB-04 | June 2026, with no month before it | Blocked outcome; no executive answer invented.                                                                                           |
| WEB-05 | August scoped to `cust_acme`       | Resolved scope retains exactly that customer; mobile layout and keyboard citation access work.                                           |
| WEB-06 | Service 503 or evidence 404        | Recoverable visible error; no stale evidence displayed.                                                                                  |
| WEB-07 | Reload after completion            | The page is cleared; after a new sign-in, the address opens the same investigation.                                                      |

WEB-08: Malformed answer responses fail closed with a readable error. Markup in
document evidence renders as plain text and cannot execute. Opening a citation
moves keyboard focus to the trail's heading.

WEB-09: Synthetic August scoped to `cust_riviera` shows €300 in the
MRR-by-plan table, with exactly that resolved customer scope and no full-company
values. Chart citation opens its protected query evidence. The recorded-plan
disclosure opens with Enter, lists six steps and the terminal outcome, and
allows citation inspection without additional tool execution or mobile overflow.

WEB-10: Synthetic warning breakdown evidence with unassigned MRR shows the
incomplete label and separately cited unassigned value. Missing chart evidence
shows an unavailable message while retaining a valid executive answer.

WEB-11: Missing, invalid, wrong-period, malformed, duplicate-plan, or broadened
chart source evidence must not produce a chart. Rows must match retained query
values; incoherent reconciliation suppresses the chart. Reads are repeatable,
and the chart and provenance survive PostgreSQL persistence across API instances.
Executable coverage: schema contract, investigations package, API answer and live
PostgreSQL tests, plus browser tests.

WEB-12: Month and customers are controls in the question. A month without complete
data cannot be chosen. Follow-ups use the stored scope, not the controls.

WEB-13: Investigate August for all customers, calculate churn, then investigate
cust_riviera. Open the first from past investigations: scope, 25% churn, and its
evidence are restored without rerunning anything. No tokens enter URLs or browser
storage. A search with no matches has an explicit empty state.

WEB-14: Copy a multiline Markdown excerpt. Clipboard text is verbatim; the copy
button is below and left aligned with the excerpt. “Copied” and its checkmark
reset after two seconds. Sources disclosures support keyboard use; mobile
content remains within the viewport.

WEB-15: Sign out, then reuse the old session token: the server returns 401. If
the server cannot be reached, the page still signs out and says the session was
not ended. After too many failed sign-ins, the page says when to try again.

WEB-16: Select Acme's €2,400 loss. The trail shows the sentence, August €0 minus
July €2,400, the query, and only Acme's subscription rows, including its
cancellation date, with the figure highlighted. Escape or Close returns focus to the
figure. On a narrow screen the page behind the sheet is unreachable.

WEB-17: Ask why customers left, then which countries changed, then who is behind
Germany's change, then why those customers left. The path lists each step in order;
the last covers only Germany's customers and replaces the first reasons step.
Choosing another country removes what came from Germany. Reopening from history
restores the path without new requests.

WEB-18: August for all customers shows Left −€2,400, Paid less −€100, Paid more
+€200, New or returning +€600, and a net change of −€1,700, from one zero line at
390 px and 1440 px. Each value opens its trail. The trend labels its first and latest
values and breaks where a month has no complete data.

WEB-19: Open an investigation's address as another user with the same customers:
refused until the owner shares it, readable afterwards without follow-ups, and
refused again once sharing stops. A user who may not see all its customers is refused
throughout. Every refusal reads the same.

WEB-20: Every screen passes the automated WCAG 2.2 AA rules at 1440, 390, and 320 px,
never scrolls sideways, also with wider text spacing, and can be used by keyboard
with a visible focus ring.

WEB-21: With a model that proposes two sources, a supported support hypothesis, a usage
hypothesis citing support records, and a pricing hypothesis citing invented evidence,
the page lists all four proposals. It accepts the first two and gives a reason for each
rejection. Text from a malformed reply is neither stored nor shown.
