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
        json('/investigations/mrr-decline', {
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
          '/investigations/mrr-decline',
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
      '/investigations/mrr-decline',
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
        new Request(base + path + '/country-follow-ups', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-session-token': bob,
          },
          body: JSON.stringify({
            investigationId: 'stolen-child',
            action: 'breakdown_mrr_by_country',
          }),
        }),
      )
    ).status,
    404,
  );
  assert.equal(await store.get('stolen-child'), undefined);
  const child = await api.fetch(
    new Request(base + path + '/country-follow-ups', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-session-token': alice,
      },
      body: JSON.stringify({
        investigationId: 'alice-child',
        action: 'breakdown_mrr_by_country',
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
      '/investigations/mrr-decline',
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
      '/investigations/mrr-decline',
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
    await signedIn(api).fetch(json('/investigations/mrr-decline', start))
  ).json();
  const path = '/investigations/parent';
  const child = { investigationId: 'child' };
  const evidence = `/evidence/${record.evidenceIds[0]}`;
  const reads = ['', '/answer', evidence].map(
    (route) => () => new Request(base + path + route),
  );
  const followUps = [
    [
      'follow-up-context',
      { month: '2026-08-01', permittedCustomerIds: ['cust_acme'] },
    ],
    ['country-follow-ups', { ...child, action: 'breakdown_mrr_by_country' }],
    ['customer-follow-ups', { ...child, country: 'DE' }],
    [
      'customer-churn-follow-ups',
      { ...child, action: 'get_customer_churn_rate' },
    ],
    [
      'cross-source-follow-ups',
      { ...child, question: 'Investigate revenue losses across sources' },
    ],
  ].map(
    ([route, body]) =>
      () =>
        json(`${path}/${route}`, body),
  );
  for (const request of [
    () => json('/investigations/mrr-decline', { ...start, ...child }),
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
