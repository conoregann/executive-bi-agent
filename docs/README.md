# Documentation

Start with scope and plan. Read the others when your change touches them.

| Document                                            | Answers                                                       |
| --------------------------------------------------- | ------------------------------------------------------------- |
| [Scope](scope.md)                                   | What are we building, for whom, and what is excluded?         |
| [Plan](plan.md)                                     | What is wrong today, and what comes next?                     |
| [Results](results.md)                               | What has been measured, and how?                              |
| [Threat model](threat-model.md)                     | What could go wrong, and what prevents it?                    |
| [Architecture](architecture/README.md)              | How does the current system work, and which contract applies? |
| [Metric catalog](metrics/metric-catalog.md)         | How is each metric defined and calculated?                    |
| [Company context](discovery/company-context.md)     | Who is the fictional company, and which terms do we use?      |
| [Question contract](discovery/question-contract.md) | Which questions are understood, and when do we ask?           |
| [Database guide](../infra/postgres/README.md)       | How do I run, upgrade, and troubleshoot PostgreSQL?           |

Acceptance cases for user-visible and safety-critical behavior live in `evals/`.
