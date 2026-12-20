# Project plan

This plan takes the project from its current state to the version 1 defined in
[scope](scope.md). Work through the phases in order. Each numbered item is
roughly one reviewable pull request.

**Current phase: 1.** Update this line and the checkboxes as work merges.

## Where the project stands

Reviewed on 20 December 2026.

**Strong:** metric logic, evidence links, access scoping, and contract
discipline. At review, formatting, type checks, and 131 tests passed. Five
live-database tests were skipped because PostgreSQL was not running.

**Weak:**

| Finding                                                                                                                         | Area         | Fixed in |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------- |
| One unauthenticated `GET //` request stops the API process. Reproduced: URL parsing sits outside the error handler.             | Reliability  | 1.1      |
| Database pools have no `error` listener, so losing an idle connection can also stop the process.                                | Reliability  | 1.1      |
| Unexpected errors return `503` and are discarded. There are no logs and no health endpoint.                                     | Operation    | 1.2      |
| An investigation and its owner are saved separately. A failure between the two leaves a record nobody can open.                 | Durability   | 1.3      |
| Sign-in has no throttling and responds faster for unknown usernames. Sign-out only clears the browser; expired sessions remain. | Security     | 1.4      |
| `pnpm lint` runs nothing. Packages rebuild each other inside their own scripts. CI never builds the web app for production.     | Engineering  | 2.1, 2.2 |
| `apps/web/src/main.tsx` is 1,746 lines, mostly one component.                                                                   | Engineering  | 2.3      |
| Schema changes live in one rerunnable script that repeats the seed data, with no version history.                               | Durability   | 2.4      |
| Five customers and three months cannot test trends, long tables, or query speed.                                                | Thoroughness | 3        |
| The headline reads “MRR for 2026-08 changed from EUR 4200.00 to EUR 2500.00; change EUR -1700.00”. Customers appear as raw IDs. | UI/UX        | 4        |
| The waterfall does not fit on mobile, gains and losses look alike, and follow-ups sit at the bottom of a long page.             | UI/UX        | 4        |
| Model quality, latency, and cost have never been measured against a live provider.                                              | Thoroughness | 5        |

## Phase 1: Make it safe to run

- [ ] **1.1 Survive bad input and lost connections.** Handle malformed URLs and
      hosts with `400`, listen for pool errors, and cap shutdown time.
- [ ] **1.2 Make failures visible.** Add structured logs with a request ID,
      route, status, and duration; add liveness and readiness endpoints. Never
      log tokens, passwords, questions, or evidence content.
- [ ] **1.3 Save ownership atomically.** Store an investigation and its owner in
      one transaction.
- [ ] **1.4 Harden sessions.** Throttle sign-in, equalize unknown-user timing,
      revoke sessions on sign-out, and remove expired sessions.

**Exit:** each finding has a test that failed before its fix, and the API
recovers from a PostgreSQL restart without being restarted itself.

## Phase 2: Make it easy to change

- [ ] **2.1 Simplify the build.** Let Turbo order package builds, and remove
      nested `pnpm --filter … build` calls from package scripts.
- [ ] **2.2 Enforce quality in CI.** Add ESLint with type-aware rules and make
      `pnpm lint` real. Build the production web app. Pin the Node version.
- [ ] **2.3 Split the large modules.** Break the web app into feature components
      and one request-state hook. Then split the schema, metric, and
      investigation entry files by capability. Behavior must not change.
- [ ] **2.4 Version the database.** Replace the rerunnable script with ordered,
      recorded migrations, and separate schema changes from synthetic seeds.
- [ ] **2.5 Start with one command.** Add `pnpm dev` support for the database,
      API, and web app, plus a documented demo user.

**Exit:** lint, build, and tests gate every pull request; migrations upgrade both
an empty and an existing database; a clean clone runs by following the README.

## Phase 3: Make the data realistic

- [ ] **3.1 Generate the company.** Produce about 200 customers from January 2025
      with a fixed seed, including upgrades, transfers, reactivations, gaps,
      and stale sources. PostgreSQL and JSON fixtures share one generator.
- [ ] **3.2 Carry customer names.** Expose display names through the analytics
      boundary and retain them in evidence beside the stable ID.
- [ ] **3.3 Expand company knowledge.** Add documents that support, contradict,
      and fail to explain specific changes.
- [ ] **3.4 Measure speed.** Record a baseline at the new size, then add indexes
      or query changes only where the measurement calls for them.

**Exit:** generation is reproducible, every month reconciles, and the first
answer meets the speed target in scope.

## Phase 4: Redesign the experience

- [ ] **4.1 Set the visual foundation.** Define type, spacing, color, and chart
      tokens for light and dark themes. Revise
      [the web guide](../apps/web/CLAUDE.md) with the new direction.
- [ ] **4.2 Lead with the answer.** Write a plain headline such as “MRR fell
      €1,700 (40%) in August”, followed by key figures and the top drivers with
      customer names. Use locale formatting throughout.
- [ ] **4.3 Fix the charts.** Distinguish gains from losses by color and label,
      fit the waterfall to mobile, and add a monthly trend.
- [ ] **4.4 Make follow-ups flow.** Offer next questions beside the finding they
      extend, show results in place, and open evidence in a side panel.
- [ ] **4.5 Improve inputs and states.** Replace typed IDs with a searchable
      customer picker, limit months to available data, and design every loading,
      empty, blocked, and error state.
- [ ] **4.6 Keep work.** Persist history on the server and give each
      investigation a URL that still enforces current access.

**Exit:** WCAG 2.2 AA audit passes, visual regression tests cover key screens at
desktop and 390 px, and five representative tasks complete without help.

## Phase 5: Answer more questions, provably

- [ ] **5.1 Add ARR and active customers.**
- [ ] **5.2 Add MRR churn and gross and net revenue retention.** Each metric gets
      a catalog definition, reconciliation tests, and evaluation cases first.
- [ ] **5.3 Accept natural-language questions.** Resolve supported metrics,
      periods, and filters into a typed request, and show the interpretation
      before the answer. Ask when a question is ambiguous.
- [ ] **5.4 Evaluate live models.** Measure grounding, refusal, latency, and cost
      on a fixed question set. Choose the default model from the results.

**Exit:** at least 100 evaluated questions, every grounding target in scope met,
and results published in `evals/`.

## Phase 6: Operate it

- [ ] **6.1 Package it.** Serve the API and built web app from one origin in a
      container, with security headers and validated configuration at startup.
- [ ] **6.2 Observe it.** Report request, query, and model latency, error rate,
      and model spend.
- [ ] **6.3 Recover it.** Document and rehearse backup, restore, rollback, and
      retention of investigations.

**Exit:** a documented deployment runs from a clean machine, and a restore
rehearsal recovers investigations with working citations.

## Working agreement

- One item per branch and pull request; split an item that grows too large.
- Reliability and security defects go ahead of planned work.
- Update contracts, evaluations, and this plan in the same pull request as the
  behavior they describe.
- New ideas enter through [scope](scope.md), not directly into a phase.
