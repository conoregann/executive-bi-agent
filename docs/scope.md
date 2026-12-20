# Project scope

## Purpose

Executive BI Agent answers one family of questions for a B2B SaaS executive:
**how did recurring revenue change, what drove it, and what evidence supports
that answer?**

Every number comes from deterministic code, every claim opens its source, and
the product says so when evidence is missing. A language model may suggest where
to look and which hypotheses fit the evidence. It never produces a number.

The company, Northstar Workspace, is fictional and all data is synthetic. The
goal is a single-company product built to production standards, not a hosted
service for real customers.

## Users

| User               | Needs                                                                    |
| ------------------ | ------------------------------------------------------------------------ |
| Executive          | A clear answer in under a minute, with the main drivers and caveats.     |
| Revenue operations | Drill-down to countries and customers, and the records behind a change.  |
| Operator           | Simple setup, user provisioning, visible health, and diagnosable errors. |

## Version 1

Version 1 is the target of the [project plan](plan.md).

| Area          | Available now                                                                   | Added for version 1                                                                                    |
| ------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Metrics       | MRR, MRR movement and breakdowns, customer churn rate                           | ARR, active customers, MRR churn rate, gross and net revenue retention                                 |
| Questions     | A month and customer form; a narrow question grammar, available only in the API | Natural-language questions about the supported metrics in the interface, with the interpretation shown |
| Investigation | Country, customer, churn, and cross-source follow-ups                           | The same paths, with suggested follow-ups ranked by relevance                                          |
| Data          | 5 customers, June–August 2026, 2 documents                                      | About 200 customers from January 2025, with realistic history and deliberate edge cases                |
| Access        | Admin and restricted users with customer grants                                 | Sign-in throttling, server-side sign-out, session cleanup                                              |
| Interface     | One answer page, session-only history                                           | Redesigned answer, persistent history, shareable links for authorized users                            |
| Operation     | Local PostgreSQL and two manually started processes                             | One-command start, health checks, structured logs, versioned migrations, deployable container          |

## Outside version 1

These are excluded, not forgotten. Adding one requires a scope change here first.

| Excluded                                             | Reason                                                                               |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Generated or exploratory SQL                         | Typed metric operations cover the questions in scope without the added risk.         |
| CAC, LTV, trial conversion                           | No spend, margin, or trial data exists. They need new source domains.                |
| Real connectors and real customer data               | The project is synthetic by design.                                                  |
| Multiple companies, SSO, self-service signup         | One company with operator-provisioned users is enough to prove access control.       |
| Forecasting, risk scores, causal claims              | Evidence supports correlation and hypotheses only.                                   |
| Autonomous actions                                   | The product recommends; people act.                                                  |
| NestJS, Redis, BullMQ, dbt, pgvector, worker service | No measured need. Reconsider only when a version 1 target cannot be met without one. |

## Quality targets

These are goals, not current results. The plan states when each is measured.

| Quality       | Target                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------ |
| Correctness   | 100% of metric values match fixtures; movement reconciles to the cent.                           |
| Grounding     | 100% of displayed numbers have a working citation; no causal claim without causal evidence.      |
| Access        | No test can read outside a user's current grants.                                                |
| Speed         | At version 1 data size, the first answer arrives within 1 second at p95 without a model.         |
| Bounded waits | A contextual investigation ends within its 30-second deadline, with a useful outcome on failure. |
| Reliability   | No request can stop the API; a database outage recovers without a restart.                       |
| Accessibility | WCAG 2.2 AA on every screen, including keyboard, zoom, and 390 px width.                         |
| Setup         | A new contributor has a working local app within 10 minutes using documented commands.           |

## Done

Version 1 is complete when every plan phase meets its exit criteria, the quality
targets above are measured and met, and the documentation describes only what exists.
