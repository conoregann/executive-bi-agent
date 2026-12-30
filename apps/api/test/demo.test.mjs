import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { createTestModel } from '@executive-bi/ai';
import { createOperationalRepository } from '@executive-bi/operations';
import { Pool } from 'pg';

import {
  createMrrDeclineApi,
  loadSyntheticMrrDeclineDependencies,
} from '../dist/index.js';
import { newToken, PostgresAccessStore, tokenHash } from '../dist/access.js';
import { PostgresModelBudget, withBudget } from '../dist/model-budget.js';
import { ADMIN_SESSION, MemoryAccess } from './helpers/memory-access.mjs';

const databaseUrl = process.env.DATABASE_URL;
const skip = !databaseUrl;
const dependencies = await loadSyntheticMrrDeclineDependencies();
const operations = createOperationalRepository(
  JSON.parse(
    await readFile(
      new URL('../../../data/synthetic/operations-2026.json', import.meta.url),
      'utf8',
    ),
  ),
);

function call(api, path, { session, body, method } = {}) {
  return api.fetch(
    new Request(`http://localhost/v1/${path}`, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: {
        'content-type': 'application/json',
        ...(session ? { 'x-session-token': session } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
}
const demoApi = (model, demo = true) =>
  createMrrDeclineApi(
    dependencies,
    new MemoryAccess(),
    undefined,
    operations,
    model,
    demo,
  );
async function visit(api) {
  const response = await call(api, 'demo', { body: {} });
  assert.equal(response.status, 200);
  return (await response.json()).sessionToken;
}

test('visits are refused unless the server is a demo', async () => {
  const api = demoApi(undefined, false);
  assert.deepEqual(await (await call(api, 'demo')).json(), {
    status: 'ok',
    available: false,
  });
  assert.equal((await call(api, 'demo', { body: {} })).status, 404);
});

test('another site cannot start a visit with a simple request', async () => {
  const response = await demoApi().fetch(
    new Request('http://localhost/v1/demo', { method: 'POST', body: '{}' }),
  );
  assert.equal(response.status, 400);
});

test('visitors do not see each other’s investigations', async () => {
  const api = demoApi();
  const [first, second] = [await visit(api), await visit(api)];
  const body = { investigationId: 'synthetic_visit', month: '2026-08-01' };
  const started = await call(api, 'investigations', { session: first, body });
  assert.equal(started.status, 201);
  const list = async (session) =>
    (await (await call(api, 'investigations', { session })).json())
      .investigations.length;
  assert.deepEqual([await list(first), await list(second)], [1, 0]);
  for (const path of ['', '/answer', '/follow-ups'])
    assert.equal(
      (
        await call(api, `investigations/synthetic_visit${path}`, {
          session: second,
        })
      ).status,
      404,
    );
});

test('all visitors share a daily limit that spares users with an account', async () => {
  const api = demoApi();
  const session = await visit(api);
  const post = (from) =>
    call(api, 'investigations', { session: from, body: {} });
  assert.equal((await post('x'.repeat(43))).status, 401);
  for (let count = 0; count < 3000; count += 1) {
    const { status } = await post(session);
    if (status !== 400) assert.fail(`${status} after ${count}`);
  }
  const refused = await post(session);
  assert.equal(refused.status, 429);
  assert.ok(Number(refused.headers.get('retry-after')) > 86_000);
  assert.equal((await post(ADMIN_SESSION)).status, 400);
  // The visitor can still read, and sign out.
  assert.equal((await call(api, 'investigations', { session })).status, 200);
  for (let count = 1; count < 500; count += 1) await visit(api);
  assert.equal((await call(api, 'demo', { body: {} })).status, 429);
});

test('when the budget is spent, answers continue without the model and say so', async () => {
  let left = 1;
  let calls = 0;
  const model = withBudget(
    createTestModel(async () => {
      calls += 1;
      return { topic: 'change', coversEverything: true };
    }),
    { spend: async () => left-- > 0 },
  );
  const api = demoApi(model);
  const session = await visit(api);
  const ask = async (question) =>
    (
      await call(api, 'investigations/resolve-question', {
        session,
        body: { question },
      })
    ).json();
  const unknown = 'Why did MRR wobble in August 2026?';
  const withModel = await ask(unknown);
  assert.equal(withModel.readBy, 'model');
  assert.equal(withModel.modelBudgetSpent, undefined);
  const without = await ask(unknown);
  assert.equal(without.status, 'unsupported');
  assert.equal(without.modelBudgetSpent, true);
  // The rules alone read this one, so no budget was needed.
  const known = await ask('Why did MRR fall in August 2026?');
  assert.equal(known.status, 'resolved');
  assert.equal(known.modelBudgetSpent, undefined);

  const parent = { investigationId: 'synthetic_budget', month: '2026-08-01' };
  await call(api, 'investigations', { session, body: parent });
  const reasons = await call(
    api,
    'investigations/synthetic_budget/follow-ups',
    {
      session,
      body: {
        kind: 'mrr_cross_source',
        investigationId: 'synthetic_budget_reasons',
        question: 'Investigate revenue losses across sources',
      },
    },
  );
  assert.equal(reasons.status, 201);
  assert.equal((await reasons.json()).record.plan.planner, 'unavailable');
  assert.equal(calls, 1);
});

test(
  'the daily budget holds for parallel calls and new processes',
  { skip },
  async (t) => {
    const pool = new Pool({ connectionString: databaseUrl });
    const client = await pool.connect();
    t.after(async () => {
      await client.query('ROLLBACK');
      client.release();
      await pool.end();
    });
    await client.query('BEGIN');
    await client.query('DELETE FROM app.model_usage');
    const spent = await Promise.all(
      [1, 2, 3, 4, 5].map(() => new PostgresModelBudget(client, 3).spend()),
    );
    assert.equal(spent.filter(Boolean).length, 3);
    assert.equal(await new PostgresModelBudget(client, 3).spend(), false);
    assert.equal(await new PostgresModelBudget(client, 4).spend(), true);
    await client.query('DELETE FROM app.model_usage');
    assert.equal(await new PostgresModelBudget(client, 0).spend(), false);
  },
);

test(
  'only visits older than a day are deleted, with what they saved',
  { skip },
  async (t) => {
    const pool = new Pool({ connectionString: databaseUrl });
    const client = await pool.connect();
    t.after(async () => {
      await client.query('ROLLBACK');
      client.release();
      await pool.end();
    });
    await client.query('BEGIN');
    const access = new PostgresAccessStore(client);
    const add = async (userId) => {
      const id = `synthetic_${randomUUID()}`;
      await client.query(
        "INSERT INTO app.investigations (investigation_id, plan) VALUES ($1, '{}')",
        [id],
      );
      await client.query(
        'INSERT INTO app.investigation_owners VALUES ($1, $2)',
        [id, userId],
      );
      return id;
    };
    const visitor = async () => {
      const hash = tokenHash(newToken());
      const userId = await access.startVisit(
        hash,
        new Date(Date.now() + 60_000),
      );
      assert.equal(await access.sessionUser(hash), userId);
      assert.equal((await access.user(userId)).role, 'admin');
      return userId;
    };
    const [old, recent] = [await visitor(), await visitor()];
    const operator = `synthetic_${randomUUID()}`;
    await client.query(
      "INSERT INTO app.users (user_id, username, password_hash, role) VALUES ($1, $1, 'synthetic', 'admin')",
      [operator],
    );
    const ids = [await add(old), await add(recent), await add(operator)];
    await client.query(
      "UPDATE app.users SET visit_started_at = now() - INTERVAL '25 hours' WHERE user_id = $1",
      [old],
    );
    await access.deleteOldVisits();
    const kept = await client.query(
      'SELECT investigation_id FROM app.investigations WHERE investigation_id = ANY($1)',
      [ids],
    );
    assert.deepEqual(
      kept.rows.map((row) => row.investigation_id).sort(),
      ids.slice(1).sort(),
    );
    assert.equal((await access.user(recent)).visitor, true);
    assert.equal((await access.user(operator)).visitor, false);
    assert.equal(await access.user(old), undefined);
  },
);

test(
  'the app role can start visits only when setup allows it',
  { skip },
  async (t) => {
    const pool = new Pool({ connectionString: databaseUrl });
    const client = await pool.connect();
    t.after(async () => {
      await client.query('ROLLBACK');
      client.release();
      await pool.end();
    });
    await client.query('BEGIN');
    const functions =
      'app.start_visit(text, timestamptz), app.delete_old_visits()';
    const attempt = async (sql) => {
      await client.query('SAVEPOINT attempt');
      await client.query('SET LOCAL ROLE executive_bi_app');
      try {
        await client.query(sql);
        return 'allowed';
      } catch (error) {
        return error.code;
      } finally {
        await client.query('ROLLBACK TO attempt');
      }
    };
    const start = `SELECT app.start_visit(repeat('a', 64), now())`;
    await client.query(
      `REVOKE EXECUTE ON FUNCTION ${functions} FROM executive_bi_app`,
    );
    assert.equal(await attempt(start), '42501');
    await client.query(
      `GRANT EXECUTE ON FUNCTION ${functions} TO executive_bi_app`,
    );
    assert.equal(await attempt(start), 'allowed');
    assert.equal(await attempt('SELECT app.delete_old_visits()'), 'allowed');
    for (const sql of [
      "INSERT INTO app.users (user_id, username, password_hash, role) VALUES ('x', 'x', 'x', 'admin')",
      'DELETE FROM app.investigations',
      'DELETE FROM app.model_usage',
    ])
      assert.equal(await attempt(sql), '42501', sql);
  },
);
