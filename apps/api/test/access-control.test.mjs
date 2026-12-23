import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createMrrDeclineApi,
  loadSyntheticMrrDeclineDependencies,
} from '../dist/index.js';
import { hashPassword, tokenHash } from '../dist/access.js';
import { InMemoryInvestigationStore } from '../../../packages/investigations/dist/index.js';
import {
  COLLEAGUE_SESSION,
  MemoryAccess,
  signedIn,
} from './helpers/memory-access.mjs';

const base = 'http://api.test/v1';
const json = (url, body, headers = {}) =>
  new Request(base + url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const get = (url, session) =>
  new Request(base + url, {
    headers: { 'x-session-token': session },
  });

test('identity scope survives omitted filters, changed IDs, follow-ups and revocation', async () => {
  const access = new MemoryAccess(await hashPassword('synthetic-password'));
  const store = new InMemoryInvestigationStore();
  // The owner must be saved with the ID, before any tool can fail.
  const reserved = new Map();
  const reserve = store.reserve.bind(store);
  store.reserve = async (...args) => {
    const result = await reserve(...args);
    const { investigationId } = args[0];
    reserved.set(investigationId, (await store.get(investigationId)).ownerId);
    return result;
  };
  const api = createMrrDeclineApi(
    await loadSyntheticMrrDeclineDependencies(),
    access,
    store,
  );
  const login = async (user) => {
    const response = await api.fetch(
      json('/sessions', { username: user, password: 'synthetic-password' }),
    );
    assert.equal(response.status, 200);
    return (await response.json()).sessionToken;
  };
  assert.equal(
    (
      await api.fetch(
        json('/investigations', {
          investigationId: 'anon',
          month: '2026-08-01',
        }),
      )
    ).status,
    401,
  );
  const alice = await login('alice');
  const bob = await login('bob');
  assert.equal(
    (
      await api.fetch(
        json(
          '/investigations',
          {
            investigationId: 'changed',
            month: '2026-08-01',
            permittedCustomerIds: ['cust_riviera'],
          },
          { 'x-session-token': alice },
        ),
      )
    ).status,
    403,
  );
  const started = await api.fetch(
    json(
      '/investigations',
      { investigationId: 'alice-scope', month: '2026-08-01' },
      { 'x-session-token': alice },
    ),
  );
  assert.equal(started.status, 201);
  const body = await started.json();
  assert.deepEqual(body.record.permittedCustomerIds, ['cust_acme']);
  const path = '/investigations/alice-scope';
  assert.equal((await api.fetch(get(path + '/answer', alice))).status, 200);
  assert.equal((await api.fetch(get(path + '/answer', bob))).status, 404);
  assert.equal(
    (
      await api.fetch(
        get(path + '/evidence/' + body.record.evidenceIds[0], bob),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await api.fetch(
        new Request(base + path + '/follow-ups', {
          kind: 'mrr_country_follow_up',
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-session-token': bob,
          },
          body: JSON.stringify({
            investigationId: 'stolen-child',
            kind: 'mrr_country_follow_up',
          }),
        }),
      )
    ).status,
    404,
  );
  assert.equal(await store.get('stolen-child'), undefined);
  const child = await api.fetch(
    new Request(base + path + '/follow-ups', {
      kind: 'mrr_country_follow_up',
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-session-token': alice,
      },
      body: JSON.stringify({
        investigationId: 'alice-child',
        kind: 'mrr_country_follow_up',
      }),
    }),
  );
  assert.equal(child.status, 201);
  assert.deepEqual(Object.fromEntries(reserved), {
    'alice-scope': 'alice',
    'alice-child': 'alice',
  });
  assert.equal(
    (await api.fetch(get('/investigations/alice-child/answer', alice))).status,
    200,
  );
  access.users.get('alice').customerIds = [];
  assert.equal((await api.fetch(get(path + '/answer', alice))).status, 404);
  access.users.get('alice').customerIds = ['cust_acme'];
  access.users.get('alice').active = false;
  assert.equal((await api.fetch(get(path + '/answer', alice))).status, 401);
  assert.equal(await access.sessionUser(tokenHash(alice)), 'alice');
});

test('retained admin document evidence is hidden after a role downgrade', async () => {
  const access = new MemoryAccess(await hashPassword('synthetic-password'));
  access.users.get('alice').role = 'admin';
  const dependencies = await loadSyntheticMrrDeclineDependencies();
  const api = createMrrDeclineApi(
    {
      ...dependencies,
      documents: [
        ...dependencies.documents,
        {
          documentId: 'admin-pricing',
          title: 'Synthetic admin pricing review',
          source: 'synthetic_knowledge',
          observedAt: '2026-08-20T12:00:00Z',
          freshness: '2026-09-01T08:00:00Z',
          content: 'Acme cancelled after a confidential pricing review.',
          customerIds: ['cust_acme'],
          access: { audience: 'admin' },
        },
      ],
    },
    access,
  );
  const login = await api.fetch(
    json('/sessions', {
      username: 'alice',
      password: 'synthetic-password',
    }),
  );
  const session = (await login.json()).sessionToken;
  const started = await api.fetch(
    json(
      '/investigations',
      {
        investigationId: 'admin-document',
        month: '2026-08-01',
      },
      { 'x-session-token': session },
    ),
  );
  assert.equal(started.status, 201);
  const body = await started.json();
  let evidencePath;
  for (const id of body.record.evidenceIds) {
    const path = `/investigations/admin-document/evidence/${id}`;
    const citation = await api.fetch(get(path, session));
    if (
      (await citation.json()).evidence.scope.documentAccess?.audience ===
      'admin'
    )
      evidencePath = path;
  }
  assert.ok(evidencePath, 'admin document was retained');
  access.users.get('alice').role = 'restricted';
  assert.equal((await api.fetch(get(evidencePath, session))).status, 404);
  assert.equal(
    (await api.fetch(get('/investigations/admin-document/answer', session)))
      .status,
    404,
  );
});

test('retained citations fail closed after the source document is reclassified', async () => {
  const access = new MemoryAccess(await hashPassword('synthetic-password'));
  access.users.get('alice').role = 'admin';
  const store = new InMemoryInvestigationStore();
  const dependencies = await loadSyntheticMrrDeclineDependencies();
  const api = createMrrDeclineApi(dependencies, access, store);
  const session = (
    await (
      await api.fetch(
        json('/sessions', {
          username: 'alice',
          password: 'synthetic-password',
        }),
      )
    ).json()
  ).sessionToken;
  const started = await api.fetch(
    json(
      '/investigations',
      {
        investigationId: 'reclassified-document',
        month: '2026-08-01',
        permittedCustomerIds: ['cust_acme'],
      },
      { 'x-session-token': session },
    ),
  );
  assert.equal(started.status, 201);
  const { record } = await started.json();
  assert.ok(record.evidenceIds.some((id) => id.startsWith('knowledge_')));
  const documentIds = [];
  for (const id of record.evidenceIds.filter((id) =>
    id.startsWith('knowledge_'),
  )) {
    const citation = await api.fetch(
      get(`/investigations/reclassified-document/evidence/${id}`, session),
    );
    documentIds.push((await citation.json()).evidence.scope.documentId);
  }
  assert.ok(
    documentIds.includes('august-sales-review'),
    JSON.stringify(documentIds),
  );
  access.users.get('alice').role = 'restricted';
  const answer = get('/investigations/reclassified-document/answer', session);
  assert.equal((await api.fetch(answer)).status, 200);
  const reclassified = createMrrDeclineApi(
    {
      ...dependencies,
      documents: dependencies.documents.map((document) =>
        document.documentId === 'august-sales-review'
          ? { ...document, access: { audience: 'admin' } }
          : document,
      ),
    },
    access,
    store,
  );
  assert.equal((await reclassified.fetch(answer)).status, 404);
});

test('every investigation route requires a session, and every stored one its owner', async () => {
  const store = new InMemoryInvestigationStore();
  const access = new MemoryAccess();
  const api = createMrrDeclineApi(
    await loadSyntheticMrrDeclineDependencies(),
    access,
    store,
  );
  const start = { investigationId: 'parent', month: '2026-08-01' };
  const { record } = await (
    await signedIn(api).fetch(json('/investigations', start))
  ).json();
  const path = '/investigations/parent';
  const child = { investigationId: 'child' };
  const evidence = `/evidence/${record.evidenceIds[0]}`;
  const reads = ['', '/answer', evidence].map(
    (route) => () => new Request(base + path + route),
  );
  const followUps = [
    { kind: 'mrr_country_follow_up' },
    { kind: 'mrr_customer_follow_up', country: 'DE' },
    { kind: 'customer_churn_follow_up' },
    {
      kind: 'mrr_cross_source',
      question: 'Investigate revenue losses across sources',
    },
  ].map((body) => () => json(`${path}/follow-ups`, { ...child, ...body }));
  for (const request of [
    () => json('/investigations', { ...start, ...child }),
    () => json('/investigations/resolve-question', { question: 'Why?' }),
    ...reads,
    ...followUps,
  ]) {
    const response = await api.fetch(request());
    assert.equal(response.status, 401, request().url);
    assert.equal((await response.json()).error, 'Valid user session required.');
  }
  // A colleague with the same grants still cannot open or continue it.
  for (const request of [...reads, ...followUps]) {
    const { url } = request();
    const response = await signedIn(api, COLLEAGUE_SESSION).fetch(request());
    assert.equal(response.status, 404, url);
    assert.equal((await response.json()).error, 'Resource not found.', url);
  }
  for (const request of reads)
    assert.equal((await signedIn(api).fetch(request())).status, 200);
  assert.equal(await store.get('child'), undefined);
});

async function sessionsApi() {
  const access = new MemoryAccess(await hashPassword('synthetic-password'));
  const api = createMrrDeclineApi(
    await loadSyntheticMrrDeclineDependencies(),
    access,
  );
  const signIn = (username, password = 'synthetic-password') =>
    api.fetch(json('/sessions', { username, password }));
  return { api, access, signIn };
}

test('sign-in stops after ten failed attempts per username, then recovers', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 7, 1) });
  const { signIn } = await sessionsApi();
  // Parallel guesses count too, and an unknown username behaves the same.
  for (const username of ['alice', 'nobody']) {
    const guesses = await Promise.all(
      Array.from({ length: 12 }, () => signIn(username, 'wrong')),
    );
    assert.deepEqual(
      guesses.map(({ status }) => status),
      [...Array(10).fill(401), 429, 429],
      username,
    );
    assert.equal(guesses[11].headers.get('retry-after'), '900');
    assert.deepEqual(await guesses[11].json(), {
      status: 'too_many_attempts',
      error: 'Too many sign-in attempts. Try again later.',
    });
  }
  assert.equal((await signIn('alice')).status, 429);
  assert.equal((await signIn('bob')).status, 200);
  t.mock.timers.tick(15 * 60 * 1000 - 1);
  assert.equal((await signIn('alice')).status, 429);
  t.mock.timers.tick(1);
  assert.equal((await signIn('alice')).status, 200);
});

test('a successful sign-in clears earlier failures', async () => {
  const { signIn } = await sessionsApi();
  for (let round = 0; round < 2; round += 1) {
    for (let guess = 0; guess < 9; guess += 1)
      assert.equal((await signIn('alice', 'wrong')).status, 401);
    assert.equal((await signIn('alice')).status, 200);
  }
});

test('an unknown username takes as long to refuse as a known one', async () => {
  const { signIn } = await sessionsApi();
  const fastest = async (username) => {
    const times = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const started = performance.now();
      assert.equal((await signIn(username, 'wrong')).status, 401);
      times.push(performance.now() - started);
    }
    return Math.min(...times);
  };
  const known = await fastest('alice');
  const unknown = await fastest('nobody');
  // Without the same password check, the gap is more than tenfold.
  assert.ok(unknown > known / 2, `known ${known} ms, unknown ${unknown} ms`);
});

test('signing out ends that session on the server and no other', async () => {
  const { api, signIn } = await sessionsApi();
  const [first, second] = await Promise.all(
    [1, 2].map(async () => (await (await signIn('alice')).json()).sessionToken),
  );
  const ask = (session) =>
    api.fetch(
      json(
        '/investigations/resolve-question',
        { question: 'Why?' },
        { 'x-session-token': session },
      ),
    );
  const signOut = (session) =>
    api.fetch(
      new Request(base + '/sessions', {
        method: 'DELETE',
        headers: session ? { 'x-session-token': session } : {},
      }),
    );
  assert.equal((await ask(first)).status, 200);
  assert.equal((await signOut(first)).status, 204);
  assert.equal((await ask(first)).status, 401);
  assert.equal((await signOut(first)).status, 401);
  assert.equal((await signOut()).status, 401);
  assert.equal((await ask(second)).status, 200);
});

test('investigation options list only customers the user may see', async () => {
  const access = new MemoryAccess(await hashPassword('synthetic-password'));
  const api = createMrrDeclineApi(
    await loadSyntheticMrrDeclineDependencies(),
    access,
  );
  const options = async (user) => {
    const signIn = await api.fetch(
      json('/sessions', { username: user, password: 'synthetic-password' }),
    );
    const { sessionToken } = await signIn.json();
    return api.fetch(get('/investigation-options', sessionToken));
  };
  const admin = await (await options('synthetic_admin')).json();
  assert.deepEqual(
    admin.customers.map((customer) => customer.customerName),
    [
      'Acme Industrial',
      'Berlin Legal',
      'London Retail Group',
      'Nordic Ventures',
      'Riviera Advisory',
    ],
  );
  // June has no month before it to compare with.
  assert.deepEqual(admin.months, [
    { month: '2026-06-01', available: false },
    { month: '2026-07-01', available: true },
    { month: '2026-08-01', available: true },
  ]);
  const alice = await (await options('alice')).json();
  assert.deepEqual(alice.customers, [
    { customerId: 'cust_acme', customerName: 'Acme Industrial' },
  ]);
  access.users.get('bob').customerIds = [];
  assert.equal((await options('bob')).status, 403);
  assert.equal(
    (await api.fetch(new Request(`${base}/investigation-options`))).status,
    401,
  );
});

test('history and links follow ownership, sharing, and current grants', async () => {
  const access = new MemoryAccess(await hashPassword('synthetic-password'));
  // Carol sees the same customer as Alice; Bob does not.
  access.users.set('carol', {
    userId: 'carol',
    role: 'restricted',
    active: true,
    customerIds: ['cust_acme', 'cust_riviera'],
  });
  const api = createMrrDeclineApi(
    await loadSyntheticMrrDeclineDependencies(),
    access,
  );
  const tokens = {};
  for (const username of ['alice', 'bob', 'carol']) {
    const response = await api.fetch(
      json('/sessions', { username, password: 'synthetic-password' }),
    );
    tokens[username] = (await response.json()).sessionToken;
  }
  const send = (user, method, path, body) =>
    api.fetch(
      new Request(base + path, {
        method,
        headers: {
          'content-type': 'application/json',
          'x-session-token': tokens[user],
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
  const status = async (...args) => (await send(...args)).status;
  const read = async (...args) => (await send(...args)).json();
  const root = '/investigations/root';
  const start = { investigationId: 'root', month: '2026-08-01' };
  await send('alice', 'POST', '/investigations', start);
  await send('alice', 'POST', `${root}/follow-ups`, {
    kind: 'mrr_country_follow_up',
    investigationId: 'country',
  });
  await send('alice', 'POST', '/investigations/country/follow-ups', {
    kind: 'mrr_customer_follow_up',
    investigationId: 'customers',
    country: 'DE',
  });

  const { investigations } = await read('alice', 'GET', '/investigations');
  assert.deepEqual(
    investigations.map((item) => [
      item.investigationId,
      item.month,
      item.permittedCustomerIds,
    ]),
    [['root', '2026-08-01', ['cust_acme']]],
  );
  const path = await read('alice', 'GET', `${root}/follow-ups`);
  assert.deepEqual(
    [path.owned, path.shared, path.records.map((item) => item.investigationId)],
    [true, false, ['country', 'customers']],
  );

  // Private until shared, even for someone with the same customers.
  const readable = [
    root,
    `${root}/answer`,
    `${root}/follow-ups`,
    '/investigations/customers/answer',
  ];
  for (const item of readable)
    assert.equal(await status('carol', 'GET', item), 404, item);
  assert.equal(await status('carol', 'PUT', `${root}/share`), 404);
  assert.equal(
    await status('alice', 'PUT', '/investigations/country/share'),
    404,
  );
  assert.equal(await status('alice', 'PUT', `${root}/share`), 200);
  for (const item of readable) {
    assert.equal(await status('carol', 'GET', item), 200, item);
    // Sharing never widens what someone may see.
    assert.equal(await status('bob', 'GET', item), 404, item);
  }
  assert.equal((await read('carol', 'GET', `${root}/follow-ups`)).owned, false);

  // Reading is all it allows, and it stays out of the reader's history.
  assert.equal(
    await status('carol', 'POST', `${root}/follow-ups`, {
      kind: 'customer_churn_follow_up',
      investigationId: 'added',
    }),
    404,
  );
  assert.equal(await status('carol', 'DELETE', `${root}/share`), 404);
  assert.deepEqual(
    (await read('carol', 'GET', '/investigations')).investigations,
    [],
  );

  // Losing the customer closes the link and the history at once.
  access.users.get('carol').customerIds = ['cust_riviera'];
  for (const item of readable)
    assert.equal(await status('carol', 'GET', item), 404, item);
  access.users.get('carol').customerIds = ['cust_acme'];
  access.users.get('alice').customerIds = ['cust_riviera'];
  assert.deepEqual(
    (await read('alice', 'GET', '/investigations')).investigations,
    [],
  );
  access.users.get('alice').customerIds = ['cust_acme'];

  assert.equal(await status('alice', 'DELETE', `${root}/share`), 200);
  for (const item of readable)
    assert.equal(await status('carol', 'GET', item), 404, item);
});
