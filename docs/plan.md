# Project plan

This plan takes the project from a working prototype to the version 1 defined in
[scope](scope.md). Work through the phases in order. Each numbered item is
roughly one reviewable pull request.

**Current phase: 1.** Update this line and the checkboxes as work merges.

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

Reviewed on 20 December 2026. Type checks, formatting, and the cross-source
benchmark passed, as did every test that ran. Live-database tests were skipped
locally because PostgreSQL was not running; CI provides a database for them.
Malformed requests and lost database connections no longer stop the API.

The principles are real in the metric, evidence, and access logic. They do not
come across because each feature was added beside the last one:

| Problem                                 | What the review found                                                                                                                                                                                              | Fixed in |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| **Five workflows, no shared engine**    | The MRR, country, customer, churn, and cross-source paths each define their own request, plan, record, answer, and route branch. The three metric follow-ups repeat the same method in `investigations`.           | 2        |
| **Evidence has no single definition**   | `metrics`, `investigations`, `retrieval`, and `schemas` each declare its shape. Answers find their evidence by searching for matching fields. Follow-ups copy their parent's evidence and rename its IDs.          | 2        |
| **Two keys for one door**               | Reads need a session, ownership, and a separate token per investigation. That token blocks saved history and shareable links. Ownership is also saved separately, so a failure can leave a record nobody can open. | 2        |
| **The example is too small**            | Five customers, three months, and two documents cannot show a trend, test speed, or make an investigation interesting.                                                                                             | 3        |
| **The interface hides the point**       | The headline reads “MRR for 2026-08 changed from EUR 4200.00 to EUR 2500.00; change EUR -1700.00”. Customers are raw IDs, gains and losses are both grey, mobile cuts off the waterfall, and follow-ups come last. | 4        |
| **The agent is barely visible**         | The question resolver is not in the interface. Adding a model can make results worse: if its plan fails, the investigation is blocked, while running without a model succeeds. Live quality is unmeasured.         | 5        |
| **Documents outweigh the product**      | Contracts and evaluations run to about 16,000 words and mix current with intended behavior. Only one evaluation is executable.                                                                                     | 2, 5, 7  |
| **Weak foundations for a large change** | `pnpm lint` runs nothing, packages rebuild each other, unexpected errors are discarded, and the web app is one 1,746-line file.                                                                                    | 1, 4     |

## Phase 1: Prepare for change

Make a large refactor safe before starting it.

- [ ] **1.1 Pin current behavior.** Record complete API responses and answers for
      every workflow, including blocked and restricted cases, as regression
      fixtures.
- [ ] **1.2 Make the checks real.** Add type-aware ESLint, let Turbo order package
      builds, and pin the Node version.
- [ ] **1.3 Make failures visible.** Log request ID, route, status, and duration;
      add liveness and readiness endpoints. Never log credentials, questions,
      or evidence content.

**Exit:** CI fails on a lint, type, or behavior regression, and an unexpected
error can be traced from its request ID.

## Phase 2: Build one spine

One evidence model, one investigation engine, one way in. This is the center of
the overhaul; later phases depend on it.

- [ ] **2.1 Define evidence once.** Keep one shape in `schemas` and use it
      everywhere. Store which evidence supports each claim instead of finding it
      by search. Share month, money, and validation helpers.
- [ ] **2.2 Build one investigation engine.** It owns reserve, run, reconcile,
      finalize, and block. A workflow becomes a definition: permitted parent,
      input, steps, and answer. Move churn first, then country, customer, MRR,
      and cross-source, one pull request each.
- [ ] **2.3 Link follow-ups to their parent.** Reference the parent's immutable
      evidence instead of copying and renaming it.
- [ ] **2.4 Use one access model.** Replace investigation tokens with session,
      ownership, and current grants. Require access control in every mode, and
      save an investigation with its owner in one transaction.
- [ ] **2.5 Harden sessions.** Throttle sign-in, equalize unknown-user timing,
      revoke sessions on sign-out, and remove expired ones.
- [ ] **2.6 Unify the API.** Use one route to start an investigation, one to
      follow up, and shared routes to read answers and evidence.
- [ ] **2.7 Shrink the contracts.** Replace per-workflow contracts with one each
      for investigations, evidence, access, and metrics. Move intended behavior
      to this plan or remove it.

**Exit:** all five workflows use the engine; the phase 1 fixtures pass except for
reviewed contract changes; a new follow-up needs one definition and its tests,
with no new route, store, or access code.

## Phase 3: Make the company believable

- [ ] **3.1 Version the database.** Use ordered, recorded migrations and keep
      schema changes separate from synthetic seeds.
- [ ] **3.2 Generate the company.** Create about 200 customers from January 2025
      with a fixed seed. One generator feeds PostgreSQL and the fixtures.
- [ ] **3.3 Write the stories.** Build in a few known events, such as a pricing
      dispute, an incident that looks related but is not, a recovery, and a month
      with missing data. Give each supporting and conflicting records.
- [ ] **3.4 Carry customer names** from analytics into evidence, beside the
      stable ID.
- [ ] **3.5 Measure speed** at the new size and optimize only what misses the
      target.

**Exit:** generation is reproducible, every complete month reconciles, each story
has a known correct answer, and the first answer meets the speed target in scope.

## Phase 4: Redesign around the answer

Design one flagship screen, then derive the rest from it.

- [ ] **4.1 Agree the design.** Mock up the August investigation on desktop and
      mobile. Set type, color, spacing, and chart tokens, and revise
      [the web guide](../apps/web/CLAUDE.md) to match.
- [ ] **4.2 Rebuild the web app in components** around one investigation view and
      one request-state hook, replacing the single file.
- [ ] **4.3 Lead with the answer.** Write “MRR fell €1,700 (40%) in August”, then
      the named customers behind it, then what remains unknown.
- [ ] **4.4 Make evidence the signature.** Select any number to open its trail in
      a side panel: claim, calculation, query, and source records.
- [ ] **4.5 Make follow-ups a path.** Offer the next question beside the finding
      it extends, and show the investigation as a connected trail.
- [ ] **4.6 Fix charts and inputs.** Distinguish gains from losses by color and
      label, fit mobile, add a trend, and replace typed IDs with a customer
      picker.
- [ ] **4.7 Keep work.** Save history on the server and give each investigation a
      link that still checks current access.

**Exit:** a first-time viewer can state the answer, its main driver, and its
source within a minute; WCAG 2.2 AA passes; visual tests cover key screens at
desktop and 390 px.

## Phase 5: Let the agent earn its name

- [ ] **5.1 Accept questions.** Turn a question into a typed request and show the
      interpretation before the answer. Ask when it is ambiguous.
- [ ] **5.2 Fail safely.** When a model plan fails, use the fixed source
      selection and say so.
- [ ] **5.3 Show the boundary.** Display what the model proposed, what the
      application accepted, and why it rejected the rest.
- [ ] **5.4 Make evaluations executable.** Turn written cases into runnable ones,
      scored against the phase 3 stories.
- [ ] **5.5 Evaluate live models.** Measure grounding, refusal, latency, and cost,
      publish the results, and choose the default model from them.

**Exit:** at least 100 executable questions, every grounding target in scope met,
and results published in `evals/`.

## Phase 6: Prove it extends

- [ ] **6.1 Add ARR and active customers.**
- [ ] **6.2 Add MRR churn and gross and net revenue retention.**

Each metric starts with a catalog definition, reconciliation tests, and
evaluation cases.

**Exit:** each metric reaches the interface through the phase 2 engine without
changes to routing, storage, or access.

## Phase 7: Package and present it

- [ ] **7.1 Start with one command,** including the database, API, web app, and a
      documented synthetic demo user.
- [ ] **7.2 Deploy as one container** serving the API and web app from one origin,
      with security headers and configuration checked at startup.
- [ ] **7.3 Operate it.** Report latency, errors, and model spend. Rehearse
      backup, restore, and rollback.
- [ ] **7.4 Tell the story.** Rebuild the README around one investigation, the
      four principles, a current screenshot, and measured results.

**Exit:** a new contributor has it running within 10 minutes, a restore keeps
working citations, and the README shows each principle with its proof.

## Decisions to confirm

Each is needed before the item it affects.

| Decision                                         | Recommendation                                                                                      | Before |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ------ |
| Remove the separate token for each investigation | Yes. Session, ownership, and current grants already identify the user and limit access.             | 2.4    |
| Keep investigations saved under the old format   | No. They are local and synthetic; reset them once instead of supporting two formats.                | 2.2    |
| Replace the grey, unbranded interface direction  | Yes. Keep it restrained, with a clear identity and color reserved for gains, losses, and citations. | 4.1    |

## Working agreement

- One item per branch and pull request; split an item that grows too large.
- Keep the app working after every merge. Migrate one workflow at a time.
- Delete what an item replaces in the same pull request.
- Reliability and security defects go ahead of planned work.
- Update contracts, evaluations, and this plan in the same pull request as the
  behavior they describe.
- New ideas enter through [scope](scope.md), not directly into a phase.
