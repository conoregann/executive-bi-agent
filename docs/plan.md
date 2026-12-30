# Project plan

This plan takes the project from a working prototype to the version 1 defined in
[scope](scope.md). Work through the phases in order. Each numbered item is
roughly one reviewable pull request.

**Current phase: 5.** Update this line and the checkboxes as work merges.

## Milestones

| Milestone       | Phases | What it proves                                                                             |
| --------------- | ------ | ------------------------------------------------------------------------------------------ |
| **Sound core**  | 1–2    | Behavior is protected, model quality has a baseline, and every workflow shares one engine. |
| **Public demo** | 3–6    | A stranger can ask a question, check the answer, and see measured results.                 |
| **Version 1**   | 7–8    | New metrics fit the design, and final tests prove every quality target.                    |

If time runs short, cut metrics or interface extras first. Keep tests,
evaluation, access control, and the hosted demo.

## The idea to make obvious

**Ask why revenue changed. Get an answer you can check.** Four principles carry
that idea. Each must be visible in the product, owned by one place in the code,
and proven by a test. Work that strengthens none of them waits.

| Principle                            | In the product                                         | Home in the code                        | Proof                                                  |
| ------------------------------------ | ------------------------------------------------------ | --------------------------------------- | ------------------------------------------------------ |
| **Code calculates; models propose.** | Accepted and rejected model proposals are shown.       | `metrics` calculates, `ai` proposes     | No model output can change a number.                   |
| **Every claim opens its evidence.**  | Each number opens its calculation, query, and records. | One evidence model in `schemas`         | Every displayed number resolves to stored evidence.    |
| **It says what it does not know.**   | Gaps and conflicts appear beside the answer.           | Investigation outcomes                  | Missing or unreconciled data never produces an answer. |
| **Access follows the data.**         | Users see their scope and only what it permits.        | One access check in front of every read | Revoking a grant closes old answers too.               |

## Where the project stands

Reviewed on 30 December 2026. Phases 1 to 4 are complete, and so is phase 5 apart from
5.5. The app starts with one command. These weaknesses remain:

| Weakness                            | What is known                                                                                                                                                                                          | Fixed in |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| **Live model quality is unproven**  | One run of one model read 88% of the supported held-out questions, against a target of 95%. It showed a cause in 6 of 7 cases where none could be named; the fix is tested only with a stand-in model. | 5.5      |
| **Nobody else can open it**         | It has no host, request limits, daily model budget, or separate visitors.                                                                                                                              | 6.2, 6.3 |
| **Nobody would notice a failure**   | Health checks and logs exist, but no alerts, backups, or rehearsed restore.                                                                                                                            | 6.4      |
| **Only MRR and churn can be asked** | ARR, active customers, and retention are not calculated.                                                                                                                                               | 7        |

## Phase 1: Prepare for change

Make a large refactor safe before starting it.

- [x] **1.1 Pin current behavior.** Record complete API responses and answers for
      every workflow, including blocked and restricted cases, as regression
      [fixtures](../apps/api/test/fixtures/behavior).
- [x] **1.2 Make the checks real.** Add type-aware ESLint, let Turbo order package
      builds, and pin the Node version.
- [x] **1.3 Make failures visible.** Log request ID, route, status, and duration;
      add liveness and readiness endpoints. Never log credentials, questions,
      or evidence content.
- [x] **1.4 Measure the starting point.** Add answer speed against PostgreSQL,
      load, and memory to [results](results.md). Run the existing cross-source
      scenarios once against a live model on a free tier and record accepted
      proposals, citation validity, response time, tokens, and cost. Later
      phases compare with this. A second model and repeated runs belong to 5.5.
- [x] **1.5 Write the [threat model](threat-model.md).** Cover hostile questions
      and documents, stolen sessions, cross-customer access, model spend, and a
      public demo. Link each risk to its control, test, or plan item.

**Exit:** CI fails on a lint, type, or behavior regression; an unexpected error
can be traced from its request ID; and every later result has
a baseline.

## Phase 2: Build one spine

One evidence model, one investigation engine, one way in. This is the center of
the overhaul; later phases depend on it.

- [x] **2.1a Define evidence once.** Keep one shape in `schemas` and use it
      everywhere. Share the month and validation helpers that packages repeat.
- [x] **2.1b Store what supports each claim** when an investigation runs, instead
      of finding it by search when an answer is read.
- [x] **2.2 Build one investigation engine.** It owns reserve, run, reconcile,
      finalize, and block. A workflow becomes a definition: permitted parent,
      input, steps, and answer. Move one workflow per pull request:
  - [x] Churn
  - [x] Country
  - [x] Customer
  - [x] MRR
  - [x] Cross-source
- [x] **2.3 Link follow-ups to their parent.** Reference the parent's immutable
      evidence instead of copying and renaming it.
- [x] **2.4 Use one access model.** Replace investigation tokens with session,
      ownership, and current grants. One pull request each, in this order:
  - [x] Save an investigation with its owner in one transaction.
  - [x] Require access control in every mode, including tests and evaluations.
  - [x] Remove investigation tokens from the API, web app, and database.
- [x] **2.5 Harden sessions.** Throttle sign-in, equalize unknown-user timing,
      revoke sessions on sign-out, and test and remove expired ones.
- [x] **2.6 Unify the API.** Use one route to start an investigation, one to
      follow up, and shared routes to read answers and evidence.
- [x] **2.7 Shrink the contracts.** Replace per-workflow contracts with one each
      for investigations, evidence, access, and metrics. Move intended behavior
      to this plan or remove it.

**Exit:** all five workflows use the engine; the phase 1 fixtures pass except for
reviewed contract changes; a new follow-up needs one definition and its tests,
with no new route, store, or access code.

## Phase 3: Make the company believable

- [x] **3.1 Version the database.** Use ordered, recorded migrations and keep
      schema changes separate from synthetic seeds.
- [x] **3.2 Generate the company.** Create about 200 customers from January 2025
      with a fixed seed. One generator feeds PostgreSQL and the fixtures.
- [x] **3.3 Write the stories.** Build in a few known events, such as a pricing
      dispute, an incident that looks related but is not, a recovery, and a month
      with missing data. Give each supporting and conflicting records. Write down
      the correct answer before any model sees the story.
- [x] **3.4 Carry customer names** from analytics into evidence, beside the
      stable ID.
- [x] **3.5 Measure speed** at the new size and optimize only what misses the
      target.

**Exit:** generation is reproducible, every complete month reconciles, each story
has a known correct answer, and the first answer meets the speed target in scope.

## Phase 4: Redesign around the answer

Design one flagship screen, then derive the rest from it.

- [x] **4.1 Agree the design.** Mock up the August investigation on desktop and
      mobile. Set type, color, spacing, and chart tokens, and revise
      [the web guide](../apps/web/CLAUDE.md) to match.
- [x] **4.2 Rebuild the web app in components** around one investigation view and
      one request-state hook, replacing the single file.
- [x] **4.3 Lead with the answer.** Write “MRR fell €1,670 (1.1%) in August”, then
      the named customers behind it, then what remains unknown.
- [x] **4.4 Make evidence the signature.** Select any number to open its trail in
      a side panel: claim, calculation, query, and source records.
- [x] **4.5 Make follow-ups a path.** Offer the next question beside the finding
      it extends, and show the investigation as a connected trail.
- [x] **4.6 Fix charts and inputs.** Distinguish gains from losses by color and
      label, fit mobile, add a trend, and replace typed IDs with a customer
      picker.
- [x] **4.7 Keep work.** Save history on the server and give each investigation a
      link that still checks current access.

**Exit:** a first-time viewer can state the answer, its main driver, and its
source within a minute; WCAG 2.2 AA passes; visual tests cover key screens at
desktop and 390 px.

## Phase 5: Let the agent earn its name

- [x] **5.1 Accept questions.** Turn a question into a typed request and show the
      interpretation before the answer. Ask when it is ambiguous, including a
      “which segment” question that names no dimension. Offer the supported
      metrics for an unknown term, and say which part of a request cannot be
      answered.
- [x] **5.2 Fail safely.** When a model plan fails, use the fixed source
      selection and say so.
- [x] **5.3 Show the boundary.** Display what the model proposed, what the
      application accepted, and why it rejected the rest.
- [x] **5.4 Build the evaluation set.** Write at least 100 questions with their
      expected interpretation, answer, and sources. Include ambiguous,
      unsupported, out-of-scope, and hostile cases. Keep a held-out portion that
      is never used for tuning.
- [x] **5.4b Let a model help read questions.** The rules alone read half of the
      supported held-out questions. Ask a model for the topic of words they do not
      know, and keep every other decision in the rules. Measure it live in 5.5.
- [ ] **5.5 Compare models.** Run Gemini 3.5 Flash-Lite and Gemini 3.1 Flash-Lite on
      the free tier, at least three times each. Report the measures in scope with their
      variation, plus cost and response time per answer. Record the model version,
      date, and dataset seed.
- [x] **5.6 Compare retrieval.** Keep keyword search unless embeddings could find
      more sources without weakening access rules. They cannot today: keyword
      search already finds [every document the rules allow](results.md#retrieval).
- [x] **5.7 Guard quality.** Run the deterministic cases on every pull request,
      and fail when a score falls. Run live models on demand and before a release,
      within a spending limit.

**Exit:** one command reproduces the results table, the default model meets every
answer-quality target in scope on held-out questions, and known failures are
published beside the results.

## Phase 6: Put it in front of people

- [x] **6.1 Start with one command,** including the database, API, web app, and a
      documented synthetic demo user. Setup takes three commands or fewer.
- [ ] **6.2 Deploy as one container** serving the API and web app from one origin,
      over HTTPS, with security headers and configuration checked at startup.
      Refuse default passwords, and connect with a database role limited to `app`
      instead of the owner. The container, headers, checks, and role are built;
      deploying waits for a host.
- [ ] **6.3 Protect a public demo.** Use synthetic data and an isolated demo
      account that keeps visitors' questions apart. Limit requests and
      daily model spend; when the budget runs out, continue without the model and
      say so. Reset demo data on a schedule.
- [ ] **6.4 Operate it.** Report availability, latency, errors, and model spend,
      and alert on each target in scope. Rehearse backup, restore, and rollback.
      Break something on purpose and write a short incident report.
- [ ] **6.5 Tell the story.** Rebuild the README around one investigation: live
      link, screenshot, architecture diagram, the four principles, key decisions
      with the options rejected, measured results and method, limitations, CI
      badge, and licence.

**Exit:** a stranger can complete an investigation from the README without help;
a new contributor has it running within 10 minutes; a restore keeps working
citations; and the demo has met its availability target for 30 days.

## Phase 7: Prove it extends

- [ ] **7.1 Add ARR and active customers.**
- [ ] **7.2 Add MRR churn and gross and net revenue retention.**

Each metric starts with a catalog definition, reconciliation tests, and
evaluation cases. These are the agreed starting points:

| Metric                  | Monthly formula                                             |
| ----------------------- | ----------------------------------------------------------- |
| Active customers        | Distinct customers with positive MRR                        |
| Gross revenue retention | `(starting - churned - contraction) / starting`             |
| Net revenue retention   | `(starting - churned - contraction + expansion) / starting` |

Both retention rates are `null` when starting MRR is zero. Net retention can
exceed 100%.

**Exit:** each metric reaches the interface and the evaluation set through the
phase 2 engine, without changes to routing, storage, or access.

## Phase 8: Prove the result

Test the finished product as a whole and publish what it achieved.

- [ ] **8.1 Run the final acceptance tests.** On one release candidate, run every
      test, the access and accessibility audits, the restore rehearsal, and the
      held-out evaluation. Record a result for every target in scope.
- [ ] **8.2 Measure efficiency.** At version 1 data size, record answer speed,
      database time, throughput, memory, page weight, and cost per answer. Raise
      the load until something fails, and name what failed first.
- [ ] **8.3 Compare before and after.** Set the phase 1 starting point beside the
      final figures. Explain the largest gain, and keep results that got worse.
- [ ] **8.4 Publish the evidence.** Complete [results](results.md) with methods,
      environment, commit, and raw output. Add a short write-up of the hardest
      problems, the options rejected, and what the measurements changed.

**Exit:** every target in scope has a published result; one documented command
reproduces each figure; and the README shows the main results with their method.

## Risks

| Risk                                                | Response                                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| The phase 2 refactor grows without visible progress | Migrate one workflow per pull request. Stop after two if the engine is not removing code.        |
| The evaluation rewards answers written for the test | Fix expected answers first, keep questions held out, and publish failures.                       |
| A model adds cost without improving answers         | Compare every result with the no-model path. Leave the model off by default if it does not help. |
| A public demo is abused or becomes expensive        | Complete 6.3 before publishing a link. Enforce limits on the server.                             |
| The plan outlasts the time available                | Stop at a milestone. Each one leaves a complete, explainable product.                            |

## Decisions

| Decision                             | Outcome                                                                                   | Affects |
| ------------------------------------ | ----------------------------------------------------------------------------------------- | ------- |
| Choose a demo host and monthly limit | **Open.** Pick one that does not sleep between visits and supports a hard spending limit. | 6.2     |
| Choose models and a budget           | Gemini 3.5 Flash-Lite and Gemini 3.1 Flash-Lite on the free tier, so nothing is spent.    | 5.5     |
| Choose a licence                     | MIT. See [LICENSE](../LICENSE).                                                           | 6.5     |

## Working agreement

- One item per branch and pull request; split an item that grows too large.
- Keep the app working after every merge. Migrate one workflow at a time.
- Delete what an item replaces in the same pull request.
- Reliability and security defects go ahead of planned work.
- Update contracts, evaluations, and this plan in the same pull request as the
  behavior they describe.
- New ideas enter through [scope](scope.md), not directly into a phase.
