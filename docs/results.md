# Results

Measured figures only. Targets are in the [scope](scope.md#quality-targets), and
the final measurements are phase 8 of the [plan](plan.md).

## Starting point

Measured on 20 December 2026, before the planned overhaul.

| Measure                         | Result                | Reproduce                               |
| ------------------------------- | --------------------- | --------------------------------------- |
| Automated tests                 | 145 passed, 0 skipped | `pnpm test` with both database URLs set |
| Evidence and model-safety cases | 47 of 47 passed       | `pnpm eval:cross-source`                |
| First answer, half of requests  | Within 1 ms           | `pnpm eval:performance`                 |
| First answer, 95% of requests   | Within 1.4 ms         | `pnpm eval:performance`                 |
| Compressed JavaScript           | 96 kB                 | `pnpm build`                            |

**How answer speed was measured:** 1,000 consecutive requests after 100 warm-up
requests, on an Apple M3 Pro with Node.js 22.23.5. Each one starts an
investigation and reads its answer over local HTTP. The slowest of three runs is
shown.

**What it does not show:** this is code speed on five customers held in memory.
It excludes PostgreSQL, sign-in, network distance, and model calls, so it is not
the speed a hosted user would see.

## Not measured yet

| Measure                                              | Plan item    |
| ---------------------------------------------------- | ------------ |
| Answer speed with PostgreSQL, under load, and memory | 1.4, 8.2     |
| Answer speed with about 200 customers                | 3.5          |
| Live model accuracy, citations, and cost             | 1.4, 5.5     |
| Availability and recovery time                       | 6.4          |
| Accessibility audit                                  | Phase 4, 8.1 |

## Adding a result

Record the date, commit, environment, data size, and command. Keep earlier
figures so progress stays visible, and keep results that got worse.
