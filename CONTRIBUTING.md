# Contributing

1. Pick the next item in the [plan](docs/plan.md). Propose anything outside it as
   a [scope](docs/scope.md) change first.
2. Read [CLAUDE.md](CLAUDE.md) and the guide in the folder you are changing. They
   hold the project rules for people and coding agents alike.
3. Branch from `main`, for example `fix/malformed-request-crash`.
4. Make the change with its tests, contract, and evaluation updates.
5. Run the checks below and open a pull request.

## Checks

```bash
pnpm format:check
pnpm lint
pnpm check
pnpm test
```

Behavior fixtures in `apps/api/test/fixtures/behavior` hold complete API
responses for every workflow. A failure means the API changed. If the change is
intended, regenerate them, then review the fixture diff with the code:

```bash
pnpm build
pnpm --filter @executive-bi/api test:update-behavior
```

Browser tests need Chromium once:

```bash
pnpm --filter @executive-bi/web exec playwright install chromium
```

Live database tests run only when `DATABASE_URL` and `ANALYTICS_DATABASE_URL` are
set. Follow the [database guide](infra/postgres/README.md), and report any skips.
[CI](.github/workflows/ci.yml) runs these checks with PostgreSQL, database
verification, the cross-source benchmark, and a check of the app as one container.

CI also fails if a question-reading or known-answer score falls below its floor in
`apps/api/test/quality-floor.test.mjs`.

Before a release, start the
[Live model evaluation](.github/workflows/live-models.yml) workflow by hand. It needs
a `GEMINI_API_KEY` or `OPENAI_API_KEY` repository secret, and stops at the spending
limit you give. Download the run it saves and commit it to `evals/questions/runs`.

For documentation-only changes, check formatting, links, and `git diff --check`.
