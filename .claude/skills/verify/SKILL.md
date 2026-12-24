---
name: verify
description: 'Check a change to Executive BI Agent against a seeded database and the question set, and try to break it. Use before calling a runtime, contract, metric or schema change done, but not for docs alone.'
---

`CLAUDE.md` says which checks each kind of change needs. This is how to run them in a cloud session.

1. Start and fill the database:

   ```sh
   docker info >/dev/null 2>&1 || (nohup dockerd >/tmp/dockerd.log 2>&1 &)
   until docker info >/dev/null 2>&1; do sleep 1; done
   docker compose up -d --wait db && pnpm db:migrate && pnpm db:seed
   export DATABASE_URL=postgres://executive_bi:executive_bi_local_only@127.0.0.1:5433/executive_bi
   export ANALYTICS_DATABASE_URL=postgres://executive_bi_analytics:synthetic_analytics_local_only@127.0.0.1:5433/executive_bi
   ```

2. `pnpm format:check`, `pnpm lint`, `pnpm check`.
3. `pnpm test --env-mode=loose --concurrency=1`. Without `loose`, Turbo hides the installed browser from the accessibility tests. Without `concurrency=1`, the sign-in timing test can fail because the machine is busy. If it still fails, run it alone before changing any code.
4. If the change affects how questions are read or answered: `pnpm eval:questions` and `pnpm eval:cross-source`. Compare the scores with `main`.
5. Try to break it: a question outside the scope, a customer the user may not see, an instruction hidden in a document, a model reply that isn't valid.
6. Say what you ran, the scores before and after, and anything skipped.
