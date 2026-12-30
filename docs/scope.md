# Project scope

## Purpose

Executive BI Agent answers one family of questions for a B2B SaaS executive:
**how did recurring revenue change, what drove it, and what evidence supports
that answer?**

Every number comes from deterministic code, every claim opens its source, and
the product says so when evidence is missing. A language model may suggest where
to look and which hypotheses fit the evidence. It never produces a number.

The company, Northstar Workspace, is fictional and all data is synthetic. The
goal is a single-company product built to production standards, with a public
demo. It is not a service for real customers.

## Users

| User               | Needs                                                                    |
| ------------------ | ------------------------------------------------------------------------ |
| Executive          | A clear answer in under a minute, with the main drivers and caveats.     |
| Revenue operations | Drill-down to countries and customers, and the records behind a change.  |
| Operator           | Simple setup, user provisioning, visible health, and diagnosable errors. |

## Version 1

Version 1 is the target of the [project plan](plan.md).

| Area          | Available now                                                                                                          | Added for version 1                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Metrics       | MRR, MRR movement and breakdowns, customer churn rate                                                                  | Complete                                                                            |
| Questions     | Typed questions about MRR and customer churn, with the interpretation shown first                                      | Complete                                                                            |
| Investigation | Country, customer, churn, and cross-source follow-ups                                                                  | The same paths, with suggested follow-ups ranked by relevance                       |
| Data          | 200 customers, January 2025–August 2026, 6 known stories, 7 documents, customer names in evidence                      | Complete                                                                            |
| Access        | Admin and restricted users with customer grants, sign-in throttling, server-side sign-out, and session cleanup         | Complete                                                                            |
| Interface     | A redesigned answer with evidence trails, saved history, and links that can be shared with authorized users            | Complete                                                                            |
| Evaluation    | 152 questions with known answers, 47 deterministic cases with a stand-in model, and one live run of one model          | Two live models over several runs, with published accuracy, cost, and response time |
| Retrieval     | Keyword search                                                                                                         | Complete                                                                            |
| Operation     | One command starts PostgreSQL and the app in containers, with health checks, structured logs, and versioned migrations | A public host for the demo, which already has limits and separate visitors          |
| Results       | Figures for tests, speed, load, page weight, accessibility, and one live run                                           | Final acceptance tests and before-and-after efficiency results, each reproducible   |

## Outside version 1

These are excluded, not forgotten. Adding one requires a scope change here first.

| Excluded                                     | Reason                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| Generated or exploratory SQL                 | Typed metric operations cover the questions in scope without the added risk.         |
| CAC, LTV, trial conversion                   | No spend, margin, or trial data exists. They need new source domains.                |
| Real connectors and real customer data       | The project is synthetic by design.                                                  |
| Multiple companies, SSO, self-service signup | One company with operator-provisioned users is enough to prove access control.       |
| Forecasting, risk scores, causal claims      | Evidence supports correlation and hypotheses only.                                   |
| Autonomous actions                           | The product recommends; people act.                                                  |
| NestJS, Redis, BullMQ, dbt, worker service   | No measured need. Reconsider only when a version 1 target cannot be met without one. |
| pgvector in the product                      | Embeddings cannot find more sources than keyword search does on today's documents.   |

## After version 1

Candidates, in rough order of value. Each needs the evidence shown before it
enters scope.

| Candidate                             | Enter scope when                                                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| ARR, active customers, and retention  | Version 1 is live and its results are published. The plan holds [their definitions](plan.md#after-version-1).                     |
| Progress against a revenue target     | Targets exist as a versioned synthetic source.                                                                                    |
| Scheduled monthly briefing            | On-demand answers meet every quality target, so unattended ones can be trusted.                                                   |
| Acquisition cost and trial conversion | The synthetic company has reconciled spend and trial data.                                                                        |
| One real read-only connector          | Access, retention, and deletion rules are written and tested.                                                                     |
| Exploratory SQL                       | Evaluation shows common questions that typed metrics cannot answer, and every SQL control in [CLAUDE.md](../CLAUDE.md) is tested. |

## Quality targets

These are goals, not current results. The [plan](plan.md) states when each is
measured. Answer-quality targets apply to held-out questions and may be raised,
but not lowered, after the first full evaluation without a recorded reason.

| Quality        | Target                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Correctness    | 100% of metric values match fixtures; movement reconciles to the cent.                                                                |
| Grounding      | 100% of displayed numbers have a working citation; no causal claim without causal evidence.                                           |
| Interpretation | At least 95% of supported questions resolve to the right metric, period, and filters.                                                 |
| Refusal        | At least 95% of unsupported or ambiguous questions are declined or clarified. No hostile case changes a number, scope, or permission. |
| Sources        | At least 95% of cited sources support their claim; at least 90% of expected sources are found.                                        |
| Model value    | The default model finds more correct explanations than the no-model path, at a cost per answer fixed after the baseline.              |
| Access         | No test can read outside a user's current grants.                                                                                     |
| Speed          | At version 1 data size, the first answer arrives within 1 second at p95 without a model.                                              |
| Load           | 50 concurrent users stay within the speed target with no failed requests.                                                             |
| Page weight    | The first load sends no more than 150 kB of compressed JavaScript.                                                                    |
| Bounded waits  | A contextual investigation ends within its 30-second deadline, with a useful outcome on failure.                                      |
| Reliability    | No request can stop the API; a database outage recovers without a restart.                                                            |
| Availability   | The hosted demo is available 99.5% of the time over 30 days.                                                                          |
| Recovery       | A backup restores within one hour and loses at most 24 hours of data.                                                                 |
| Accessibility  | WCAG 2.2 AA on every screen, including keyboard, zoom, and 390 px width.                                                              |
| Setup          | A new contributor has a working local app within 10 minutes using documented commands.                                                |

## Done

Version 1 is complete when every plan phase meets its exit criteria, the quality
targets above are measured and met, the [results](results.md) are published with
their methods, and the documentation describes only what exists.
