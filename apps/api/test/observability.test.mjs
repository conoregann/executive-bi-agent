import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect } from 'node:net';
import test from 'node:test';
import { InMemoryInvestigationStore } from '@executive-bi/investigations';
import {
  createMrrDeclineApi,
  createMrrDeclineServer,
  createPostgresMrrDeclineApi,
  loadSyntheticMrrDeclineDependencies,
} from '../dist/index.js';
import { MemoryAccess, signedIn } from './helpers/memory-access.mjs';

const SECRET = 'synthetic-secret-value';

async function serve(t, api, readiness) {
  const entries = [];
  const server = createMrrDeclineServer(api, {
    log: (entry) => entries.push(entry),
    readiness,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    entries,
    port: server.address().port,
    post: (path, body, headers) =>
      fetch(base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      }),
    /** The request entry is written once the response has closed. */
    async logged(count) {
      for (let i = 0; i < 100 && entries.length < count; i += 1)
        await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal(entries.length, count, JSON.stringify(entries));
      return entries;
    },
  };
}
const api = (store, operations, model) =>
  loadSyntheticMrrDeclineDependencies().then((dependencies) =>
    signedIn(
      createMrrDeclineApi(
        dependencies,
        new MemoryAccess(),
        store,
        operations,
        model,
      ),
    ),
  );
const start = { investigationId: SECRET, month: '2026-08-01' };

test('each request logs its ID, route template, status, and duration only', async (t) => {
  const { base, post, logged } = await serve(t, await api());
  const started = await post('/v1/investigations/mrr-decline', start);
  const { accessToken, record } = await started.json();
  const headers = { authorization: `Bearer ${accessToken}` };
  const evidence = `/v1/investigations/${SECRET}/evidence/${record.evidenceIds[0]}`;
  await fetch(base + evidence, { headers });
  await fetch(`${base}/v1/investigations/${SECRET}/answer`, { headers });
  await post('/v1/investigations/resolve-question', { question: SECRET });
  await fetch(`${base}/${SECRET}?token=${SECRET}`);
  const entries = await logged(5);
  assert.deepEqual(
    entries.map(({ event, method, route, status }) => [
      event,
      method,
      route,
      status,
    ]),
    [
      ['request', 'POST', '/v1/investigations/mrr-decline', 201],
      ['request', 'GET', '/v1/investigations/:id/evidence/:evidenceId', 200],
      ['request', 'GET', '/v1/investigations/:id/answer', 200],
      ['request', 'POST', '/v1/investigations/resolve-question', 200],
      ['request', 'GET', 'unmatched', 404],
    ],
  );
  assert.equal(entries[0].requestId, started.headers.get('x-request-id'));
  assert.equal(new Set(entries.map((entry) => entry.requestId)).size, 5);
  assert.ok(entries.every((entry) => entry.durationMs >= 0));
  const text = JSON.stringify(entries);
  assert.ok(!text.includes(SECRET) && !text.includes(accessToken));
});

test('an unexpected error is traceable without its message', async (t) => {
  const store = new InMemoryInvestigationStore();
  store.get = async () => {
    throw Object.assign(new Error(`${SECRET}\n    at ${SECRET}`), {
      code: '08006',
    });
  };
  const { base, logged } = await serve(t, await api(store));
  const response = await fetch(`${base}/v1/investigations/any`, {
    headers: { authorization: `Bearer ${'x'.repeat(43)}` },
  });
  assert.equal(response.status, 503);
  const [failure, request] = await logged(2);
  const requestId = response.headers.get('x-request-id');
  assert.equal(failure.event, 'request_failed');
  assert.equal(failure.requestId, requestId);
  assert.equal(failure.error.name, 'Error');
  assert.equal(failure.error.code, '08006');
  assert.match(failure.error.stack[0], /observability\.test\.mjs:\d+/);
  assert.deepEqual([request.requestId, request.status], [requestId, 503]);
  assert.ok(!JSON.stringify([failure, request]).includes(SECRET));
});

test('a failure hidden behind a blocked investigation is traceable', async (t) => {
  const { post, logged } = await serve(
    t,
    signedIn(
      await createPostgresMrrDeclineApi(
        {
          async query() {
            throw Object.assign(new Error(SECRET), { code: '57014' });
          },
        },
        new InMemoryInvestigationStore(),
        new MemoryAccess(),
      ),
    ),
  );
  const response = await post('/v1/investigations/mrr-decline', start);
  assert.equal(response.status, 422);
  const [failure] = await logged(2);
  assert.equal(failure.event, 'step_failed');
  assert.equal(failure.step, 'compare_mrr');
  assert.equal(failure.error.code, '57014');
  assert.equal(failure.requestId, response.headers.get('x-request-id'));
  assert.ok(!JSON.stringify(failure).includes(SECRET));
});

test('source and model failures behind a partial answer are traceable', async (t) => {
  const { post, logged, entries } = await serve(
    t,
    await api(
      undefined,
      {
        async read() {
          throw new Error(SECRET);
        },
      },
      {
        async complete(phase) {
          if (phase === 'plan') return { tools: ['support'] };
          throw Object.assign(new Error(SECRET), { code: 'http_429' });
        },
      },
    ),
  );
  const parent = await (
    await post('/v1/investigations/mrr-decline', start)
  ).json();
  const response = await post(
    `/v1/investigations/${SECRET}/cross-source-follow-ups`,
    {
      investigationId: 'cross',
      question: 'Investigate revenue losses across sources',
    },
    { authorization: `Bearer ${parent.accessToken}` },
  );
  assert.equal(response.status, 201);
  await logged(4);
  assert.deepEqual(
    entries
      .filter((entry) => entry.event === 'step_failed')
      .map((entry) => [entry.step, entry.error.code, entry.requestId]),
    [
      ['read_support', undefined, response.headers.get('x-request-id')],
      ['model_synthesis', 'http_429', response.headers.get('x-request-id')],
    ],
  );
  assert.ok(!JSON.stringify(entries).includes(SECRET));
});

test('an operational query failure keeps its database code', async (t) => {
  const dependencies = await loadSyntheticMrrDeclineDependencies();
  const store = new InMemoryInvestigationStore();
  const source = await serve(
    t,
    signedIn(createMrrDeclineApi(dependencies, new MemoryAccess(), store)),
  );
  const parent = await (
    await source.post('/v1/investigations/mrr-decline', start)
  ).json();
  const { post, logged } = await serve(
    t,
    signedIn(
      await createPostgresMrrDeclineApi(
        {
          async query() {
            throw Object.assign(new Error(SECRET), { code: '42P01' });
          },
        },
        store,
        new MemoryAccess(),
      ),
    ),
  );
  await post(
    `/v1/investigations/${SECRET}/cross-source-follow-ups`,
    {
      investigationId: 'cross',
      question: 'What evidence supports a pricing-related explanation?',
    },
    { authorization: `Bearer ${parent.accessToken}` },
  );
  const [failure] = await logged(3);
  assert.deepEqual(
    [failure.step, failure.error.code],
    ['operational_records', '42P01'],
  );
});

test('malformed and abandoned requests are logged', async (t) => {
  const { port, logged } = await serve(t, {
    fetch: () => new Promise(() => {}),
  });
  const malformed = connect(port, '127.0.0.1');
  malformed.end(
    'GET // HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n',
  );
  malformed.resume();
  await once(malformed, 'close');
  const [bad] = await logged(1);
  assert.deepEqual([bad.route, bad.status], ['unmatched', 400]);
  const abandoned = connect(port, '127.0.0.1');
  abandoned.write('GET /v1/unknown HTTP/1.1\r\nHost: localhost\r\n\r\n');
  await new Promise((resolve) => setTimeout(resolve, 50));
  abandoned.destroy();
  const [, dropped] = await logged(2);
  assert.equal(dropped.event, 'request_aborted');
  assert.equal(dropped.status, undefined);
});

test('liveness ignores dependencies; readiness reports and logs a failed one', async (t) => {
  let failing = false;
  const { base, logged, entries } = await serve(
    t,
    { fetch: async () => Response.json({}, { status: 401 }) },
    {
      application: async () => {},
      analytics: async () => {
        if (failing) throw Object.assign(new Error(SECRET), { code: '08006' });
      },
    },
  );
  const probe = async (path) => {
    const response = await fetch(base + path);
    return [response.status, await response.json()];
  };
  assert.deepEqual(await probe('/health/live'), [200, { status: 'ok' }]);
  assert.deepEqual(await probe('/health/ready'), [200, { status: 'ok' }]);
  assert.equal(entries.length, 0, 'healthy probes are not logged');
  failing = true;
  assert.deepEqual(await probe('/health/live'), [200, { status: 'ok' }]);
  assert.deepEqual(await probe('/health/ready'), [
    503,
    { status: 'unavailable' },
  ]);
  const [failure, request] = await logged(2);
  assert.deepEqual(
    [failure.event, failure.dependency, failure.error.code],
    ['dependency_unavailable', 'analytics', '08006'],
  );
  assert.deepEqual([request.route, request.status], ['/health/ready', 503]);
  assert.ok(!JSON.stringify(entries).includes(SECRET));
});

test('readiness fails when a dependency does not answer', async (t) => {
  const { base } = await serve(
    t,
    { fetch: async () => Response.json({}) },
    { analytics: () => new Promise(() => {}) },
  );
  const response = await fetch(`${base}/health/ready`);
  assert.equal(response.status, 503);
});
