# Threat model

What could go wrong, what prevents it today, what proves that, and what is still
missing. Reviewed on 21 December 2026 against the code, with checks against a
local API on in-memory data. Hosting rows were checked again on 30 December 2026.

**The API is not ready for a public link.** Access to customer data and sessions
is controlled and tested. Model spend and request limits are not, and nothing is deployed:
finish plan items [6.2 and 6.3](plan.md#phase-6-put-it-in-front-of-people) first.

## What is protected

| Asset                          | Why it matters                                                            |
| ------------------------------ | ------------------------------------------------------------------------- |
| Customer revenue and records   | A restricted user must see only their customers, even in synthetic data.  |
| Trust in the numbers           | An altered number, scope, or citation defeats the purpose of the product. |
| Credentials and session tokens | They open everything a user may read.                                     |
| Model and database keys        | They cost money or bypass every application check.                        |
| Availability and budget        | A public demo can be exhausted by one visitor.                            |

## Who might attack

- **A signed-in user** who wants data outside their customers.
- **Someone holding a stolen token** or guessing passwords.
- **The author of a document or record** that the model will read.
- **An anonymous visitor** to a public demo.

Operators and anyone with database or host access are trusted. All question,
document, record, and model content is untrusted.

## Risks

Status describes today's code: **controlled** means tested controls cover the risk,
**partial** means a known gap remains, and **open** means nothing limits it yet.

### Hostile questions and documents

| Risk                                                               | Control today                                                                                                                                                                                                  | Proof                                                                           | Remaining                                                                                                | Status     |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------- |
| A question changes a metric, scope, or permission, or reaches SQL. | Fixed rules read each question and show the result before it runs. For words they do not know, a model may choose one of six topics, and nothing else. SQL is fixed text with bound values; none is generated. | [Q], [B] `unsupported-*`                                                        | A larger set of hostile questions: 5.4.                                                                  | Controlled |
| A document or record tells the model to break the rules.           | The model returns only approved source names, three hypothesis types, and evidence IDs. The application checks each one. The model has no tools and never sets a number or scope.                              | [B] `plan-*`, `synthesis-*`, `cross-tool-expansion`, `prompt-injection-as-data` | The injection case uses a stand-in model that obeys the hostile text. Test live models in 5.5.           | Partial    |
| Injected text steers which supported hypothesis is shown.          | A hypothesis needs matching operational facts and is labelled tentative.                                                                                                                                       | [X], [B]                                                                        | A biased choice among supported hypotheses is still possible. Show accepted and rejected proposals: 5.3. | Partial    |
| Document text runs as code in the browser.                         | React escapes text, raw HTML is never rendered, links allow only `http`, `https`, and `mailto`, and the page runs only its own script files.                                                                   | [W] for HTML, [G]                                                               | No test covers link types: add one in 4.2. A document can still link to a harmful site.                  | Partial    |

### Stolen sessions and passwords

| Risk                                          | Control today                                                                                                                            | Proof         | Remaining                                                                                                                    | Status     |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Passwords are guessed.                        | Salted scrypt hashes, and 10 failed attempts per username in 15 minutes.                                                                 | [A], [F]      | Guesses spread over many usernames are not limited, and an attacker can delay a known user's sign-in. Limit by visitor: 6.3. | Partial    |
| Usernames are discovered.                     | Known and unknown users get the same response, limit, and password check.                                                                | [A], [F]      | None known.                                                                                                                  | Controlled |
| A stolen session token is reused.             | Tokens are random, stored only as hashes, expire after eight hours, and stay in browser memory. Sign-out ends the session on the server. | [A], [L], [W] | A token stolen from an open session works until sign-out or expiry.                                                          | Controlled |
| Another site makes the browser send requests. | Tokens travel in headers, not cookies, and the API allows no other origin.                                                               | By design     | Review again if sessions move to cookies.                                                                                    | Controlled |
| Tokens or questions leak through logs.        | Logs hold route templates, status, timing, and error codes, never content or messages.                                                   | [O]           | None known.                                                                                                                  | Controlled |

### Cross-customer access

| Risk                                                            | Control today                                                                                                                                                                               | Proof                      | Remaining                                                                                                                        | Status     |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| A user requests a customer they were not granted.               | Scope comes from current grants. Anything outside them returns `403` before a tool runs.                                                                                                    | [A], [F]                   | None known.                                                                                                                      | Controlled |
| A user opens another user's investigation.                      | Private until its owner shares it. Every read also checks current grants and document policy, and only the owner can follow up. Failures return the same `404`.                             | [A], [F]                   | Reusing an ID returns `409`, which reveals only that it exists.                                                                  | Controlled |
| Access outlives a revoked grant or reclassified document.       | Every read reloads the user, grants, and document policies.                                                                                                                                 | [A], [F]                   | None known.                                                                                                                      | Controlled |
| A coding mistake skips a customer filter.                       | The application filters every query. The analytics role is read-only and sees approved views, but for all customers.                                                                        | [F], [B] `scope-*`, [P]    | No database rule backs up the application filter. One access check (2.4) and one engine (2.2) reduce the places to get it wrong. | Partial    |
| Injected SQL or a stolen database login reaches private tables. | SQL is parameterized. Analytics use a read-only role. A hosted API saves its own data with a role that reaches only `app` and cannot add users or grants; it refuses to start as the owner. | [P], [R], `pnpm db:verify` | None known.                                                                                                                      | Controlled |
| Ownership is lost when saving fails.                            | The investigation and its owner are saved in one statement, or neither is.                                                                                                                  | [A], [L]                   | None known.                                                                                                                      | Controlled |

### Model spend

| Risk                                            | Control today                                                                                                                                     | Proof                | Remaining                                                                                  | Status     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------ | ---------- |
| One investigation costs too much or never ends. | At most two model calls, with capped output and a 30-second deadline. Reading a question makes at most one, within 8 seconds. No automatic retry. | [B] `model-deadline` | Tokens and cost are not recorded: 1.4.                                                     | Partial    |
| Many investigations drain the budget.           | None. Any signed-in user can start as many as they like, and ask as many questions.                                                               | None                 | Daily limit that continues without the model: 6.3. Set a hard limit with the provider too. | Open       |
| A provider key leaks.                           | Keys stay on the server and travel in a header. `.env` is ignored by Git, and errors omit provider messages.                                      | [M], [O]             | Host secret storage, when deployed: 6.2.                                                   | Controlled |

### Public demo

| Risk                                            | Control today                                                                                                                                                      | Proof                 | Remaining                                                                                                                                                                            | Status     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| A visitor floods the API or fills the database. | Request bodies stop at 16 KiB, and analytics queries stop after five seconds.                                                                                      | [F] for body size     | **No request limit**; 200 investigations in a row all succeeded and were kept. Sign-in also spends CPU on each attempt, now including unknown usernames. Limits and data reset: 6.3. | Open       |
| A bad request or lost database stops the API.   | Malformed requests return `400`; lost connections recover; readiness reports an outage.                                                                            | [H], [R], [O]         | Alerts: 6.4.                                                                                                                                                                         | Controlled |
| Traffic is read or the page is framed.          | Every response forbids framing and limits the page to its own files. A hosted API tells browsers to use HTTPS only.                                                | [G]                   | HTTPS itself, from the host: 6.2.                                                                                                                                                    | Partial    |
| Default passwords reach a network.              | The local database and app accept connections only from this computer. A hosted API refuses to start with a password published here or beside the local demo user. | [C], [R]              | An operator can turn the checks off with `BI_LOCAL_ONLY`. The API cannot see the owner's password.                                                                                   | Controlled |
| Demo visitors see each other's questions.       | History belongs to a user, and is saved on the server.                                                                                                             | [A]                   | **One shared demo account would show every visitor's questions.** Separate visitors: 6.3.                                                                                            | Open       |
| Real data enters the demo.                      | Revenue and operational data without a synthetic label is rejected.                                                                                                | [S], `pnpm db:verify` | None known.                                                                                                                                                                          | Controlled |

## Not assessed

Supply-chain attacks, a compromised model provider or host, and physical access.
Dependencies are locked, but nothing scans them for known vulnerabilities.

## Keeping this current

Update the affected row in the same pull request as a change to access, input,
model use, or hosting. Review the whole page before any public link and in plan
item [8.1](plan.md#phase-8-prove-the-result).

[A]: ../apps/api/test/access-control.test.mjs
[B]: ../evals/investigations/cross-source-benchmark.mjs
[C]: ../apps/api/test/config.test.mjs
[F]: ../apps/api/test/behavior.test.mjs
[G]: ../apps/api/test/web-files.test.mjs
[H]: ../apps/api/test/http-server.test.mjs
[L]: ../apps/api/test/access-postgres-live.test.mjs
[M]: ../packages/ai/test/provider.test.mjs
[O]: ../apps/api/test/observability.test.mjs
[P]: ../apps/api/test/postgres-live.integration.test.mjs
[Q]: ../apps/api/test/resolve-question.test.mjs
[R]: ../apps/api/test/runtime-live.test.mjs
[S]: ../packages/analytics/test/subscription-month-repository.test.mjs
[W]: ../apps/web/test/browser.test.mjs
[X]: ../apps/api/test/cross-source.integration.test.mjs
