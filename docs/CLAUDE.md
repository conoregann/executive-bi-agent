# Documentation Guide

Keep documentation concise, accurate, and aligned with executable tests.

- Give each fact one home: product boundaries in `scope.md`, future work in
  `plan.md`, current behavior in `architecture/`, metric definitions in
  `metrics/`, and company language and question behavior in `discovery/`.
- Keep roadmap content out of contracts. Link to the plan instead.
- Define inputs, outputs, validation, ownership, evidence, limitations, and
  non-goals when documenting a boundary.
- Never present unimplemented behavior as current.
- Change a contract together with its implementation, tests, and evaluation.
  Flag conflicts between documents and code rather than silently resolving them.
- Write for a reader new to the project. Avoid code walkthroughs.
