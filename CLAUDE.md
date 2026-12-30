# CLAUDE.md: Executive BI Agent

Evidence-backed answers about recurring revenue for a fictional SaaS company.
[Scope](docs/scope.md) defines what belongs in the product,
[the plan](docs/plan.md) defines what comes next, and
[architecture](docs/architecture/README.md) describes what exists.

These rules apply everywhere. A nested `CLAUDE.md` adds local requirements.

## Commands

```bash
docker compose up --build                 # the whole app on port 3000, with a demo user
node infra/smoke-test.mjs                 # checks that running app from outside
pnpm check                                # type checks
pnpm lint                                 # type-aware ESLint; warnings fail
pnpm test                                 # all tests; database tests skip without both database URLs
pnpm test --filter=@executive-bi/metrics  # one package, after building what it needs
pnpm format:check                         # formatting; pnpm format fixes it
pnpm db:verify                            # after schema or seed changes
pnpm db:test                              # after changing migrations
pnpm eval:cross-source                    # deterministic cross-source benchmark
pnpm eval:questions                       # how questions are read, on the question set
pnpm eval:models                          # saved live-model runs in one table; makes no model calls
pnpm eval:retrieval                       # keyword search against the best any ranking could do
pnpm eval:performance                     # first-answer speed on in-memory fixtures
pnpm eval:postgres                        # speed, load, and memory; needs both database URLs
```

Use pnpm only, with the Node version in `.nvmrc`. Turbo builds dependencies first,
so run package checks through the root scripts.

## Invariants

These override speed and convenience. Never bypass them.

1. **Deterministic metrics only.** Define metrics in the
   [catalog](docs/metrics/metric-catalog.md) and implement them in
   `packages/metrics` before exposing them. A model never infers or calculates a
   metric value. MRR operations and customer churn rate are executable today.
2. **Generated SQL is hostile input.** No generated SQL path exists, and it is
   outside version 1. Any future path must, before exposure:
   - run through a dedicated read-only PostgreSQL role;
   - pass an AST check (`pgsql-ast-parser` or equivalent) that rejects multiple
     statements and `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE`,
     `CREATE`, `GRANT`, `REVOKE`, `COPY`, `VACUUM`, `EXECUTE`, and `PREPARE`;
   - reach only `staging.*` and `analytics.*`, never `raw.*` or system catalogs;
   - enforce a 5-second timeout and a 500-row limit.
3. **Inspectable citations.** Every material number links to a `query_id`, and
   every contextual claim links to a `document_id` or source record. Distinguish
   observed facts, calculated deltas, hypotheses, and correlations.
4. **Typed tools first.** Use metric operations and scoped knowledge search.
   Never add a free-form fallback to fill a gap.
5. **Privacy and scope.** Preserve customer permissions, document
   confidentiality, immutable provenance, and follow-up scope. Never broaden
   scope to fill missing evidence or present correlation as cause.
6. **Synthetic data only.** Label every fixture, seed, and test database
   `synthetic`.

## How to work

- Read the affected code, tests, schemas, and governing contract before editing.
- Proceed on clear intent and decide reversible details yourself. Ask only when a
  material product, data, security, or architecture decision blocks progress.
- Choose the simplest design that meets the request. Do not add speculative
  abstractions, configuration, dependencies, or infrastructure.
- Keep changes surgical and match existing style. Remove only code your change
  made unused; list unrelated problems at the end without fixing them.
- Judge suggestions from other agents and bots on their merits.
- Define observable acceptance criteria first. Reproduce a bug with a failing
  test before fixing it, and establish contract tests for public boundaries.
- Update contracts, evaluations, and the plan with the behavior they describe.
  If code and a contract disagree, surface the conflict.

## Git

- Work on `feat/`, `fix/`, `chore/`, `refactor/`, `docs/`, or `test/` branches
  from `main`. Check the branch and working tree first.
- Keep one complete, reviewable capability per branch, normally one plan item.
- Use atomic Conventional Commits. Never force-push or rewrite shared history.
- Preserve unrelated changes in the working tree, commits, and pull requests.
- In a pull request, describe behavior, validation, limits, and deferred work.

## Verification

Run focused tests once while working, then run the final checks for the change once.
Don't re-run passing checks. Check as much as needed for access rules, schema changes,
and hard-to-reproduce bugs.

| Change                      | Required before completion                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| Runtime code                | Affected package tests, then `pnpm lint`, `pnpm check`, `pnpm test`, and `pnpm format:check` |
| Contract, metric, or access | The above, plus tests for affected consumers and permission isolation                        |
| Schema or seed              | The above, plus `pnpm db:verify`, `pnpm db:test`, and live database tests                    |
| Documentation only          | Prettier, local links and paths, and `git diff --check`                                      |

Review the diff for scope, contradictions, and unsupported claims. Report the
checks you ran, their results, and anything skipped. Never claim an unrun check
passed or describe planned behavior as implemented.
