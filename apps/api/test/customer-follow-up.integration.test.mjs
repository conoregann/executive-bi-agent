import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createMrrDeclineApi,
  createPostgresMrrDeclineApi,
  loadSyntheticMrrDeclineDependencies,
} from '../dist/index.js';
import { InMemoryInvestigationStore } from '@executive-bi/investigations';
import { MemoryAccess, signedIn } from './helpers/memory-access.mjs';

const admin = { role: 'admin', customerIds: [] };
function request(path, body) {
  return new Request(`http://api.test/v1/investigations${path && `/${path}`}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function setup(scope) {
  const dependencies = await loadSyntheticMrrDeclineDependencies();
  const store = new InMemoryInvestigationStore();
  const api = signedIn(
    createMrrDeclineApi(dependencies, new MemoryAccess(), store),
  );
  const root = await (
    await api.fetch(
      request('', {
        investigationId: 'root',
        month: '2026-08-01',
        ...(scope ? { permittedCustomerIds: scope } : {}),
      }),
    )
  ).json();
  const country = await (
    await api.fetch(
      request('root/follow-ups', {
        kind: 'mrr_country_follow_up',
        investigationId: 'country',
      }),
    )
  ).json();
  assert.equal(country.status, 'completed');
  return { api, dependencies, store, root, country };
}
async function child(api, id = 'accounts', selection = 'DE') {
  return api.fetch(
    request('country/follow-ups', {
      kind: 'mrr_customer_follow_up',
      investigationId: id,
      country: selection,
    }),
  );
}
test('synthetic country to customers reconciles and reads after restart without analytics', async () => {
  const { api, store } = await setup();
  const before = await store.get('country');
  const response = await child(api);
  assert.equal(response.status, 201);
  const restarted = signedIn(
    await createPostgresMrrDeclineApi(
      {
        query: async () => {
          throw new Error('analytics must not run');
        },
      },
      store,
      new MemoryAccess(),
    ),
  );
  const read = await restarted.fetch(request('accounts/answer'));
  assert.equal(read.status, 200);
  const { answer } = await read.json();
  const value = answer.contributions;
  const parent = await (await api.fetch(request('country/answer'))).json();
  const row = parent.answer.comparison.rows.find((row) => row.country === 'DE');
  for (const key of [
    'previousMrrEurCents',
    'currentMrrEurCents',
    'mrrChangeEurCents',
  ])
    assert.equal(value[key], row[key]);
  assert.equal(
    value.largestLosses.reduce((sum, row) => sum + row.mrrChangeEurCents, 0) +
      value.positiveOffsetsEurCents +
      value.remainingNetMovementEurCents,
    value.mrrChangeEurCents,
  );
  assert.ok(value.largestLosses.every((row) => !('movement' in row)));
  for (const item of answer.evidence)
    assert.equal(
      (await restarted.fetch(request(`accounts/evidence/${item.evidenceId}`)))
        .status,
      200,
    );
  assert.equal((await child(api)).status, 409);
  assert.deepEqual(await store.get('country'), before);
  assert.equal(
    (
      await api.fetch(
        request('accounts/follow-ups', {
          kind: 'mrr_customer_follow_up',
          investigationId: 'recursive',
          country: 'DE',
        }),
      )
    ).status,
    422,
  );
});
test('synthetic scope, invalid country and overrides cannot reserve a child', async () => {
  const { api, store } = await setup(['cust_acme']);
  for (const [path, body, status] of [
    [
      'root/follow-ups',
      {
        kind: 'mrr_customer_follow_up',
        investigationId: 'invalid',
        country: 'DE',
      },
      422,
    ],
    [
      'country/follow-ups',
      {
        kind: 'mrr_customer_follow_up',
        investigationId: 'invalid',
        country: 'XX',
      },
      400,
    ],
    [
      'country/follow-ups',
      {
        kind: 'mrr_customer_follow_up',
        investigationId: 'invalid',
        country: 'DE',
        month: '2026-09-01',
      },
      400,
    ],
    [
      'country/follow-ups',
      {
        kind: 'mrr_customer_follow_up',
        investigationId: 'invalid',
        country: 'DE',
        permittedCustomerIds: ['outside'],
      },
      400,
    ],
  ]) {
    assert.equal((await api.fetch(request(path, body))).status, status);
    assert.equal(await store.get('invalid'), undefined);
  }
  const result = await (await child(api)).json();
  assert.equal(result.status, 'completed');
  const { answer } = await (await api.fetch(request('accounts/answer'))).json();
  assert.deepEqual(answer.permittedCustomerIds, ['cust_acme']);
  assert.deepEqual(
    answer.contributions.rows.map((row) => row.customerId),
    ['cust_acme'],
  );
});
test('synthetic missing months, stale totals and tampered parent evidence retain blocked children', async () => {
  for (const mode of ['missing', 'stale', 'tampered']) {
    const { dependencies, store } = await setup();
    const snapshot = structuredClone(dependencies.snapshot);
    if (mode === 'missing')
      snapshot.rows = snapshot.rows.filter((row) => row.month !== '2026-07-01');
    if (mode === 'stale')
      snapshot.rows.find(
        (row) =>
          row.month === '2026-07-01' &&
          row.country === 'DE' &&
          row.isActiveAtMonthEnd,
      ).mrrEurCents += 1;
    if (mode === 'tampered') {
      const originalGet = store.get.bind(store);
      store.get = async (id) => {
        const found = await originalGet(id);
        if (id === 'country')
          found.evidence.find(
            (item) => item.scope.groupBy === 'country',
          ).content.totalMrrEurCents += 1;
        return found;
      };
    }
    const changed = signedIn(
      createMrrDeclineApi(
        { ...dependencies, snapshot },
        new MemoryAccess(),
        store,
      ),
    );
    const response = await child(changed);
    assert.equal(response.status, 422, mode);
    const result = await response.json();
    assert.equal(result.status, 'blocked');
    assert.equal((await changed.fetch(request('accounts'))).status, 200);
    assert.equal((await changed.fetch(request('accounts/answer'))).status, 422);
  }
});
test('synthetic retained contribution tampering prevents an answer', async () => {
  for (const mode of [
    'row',
    'scope',
    'link',
    'total',
    'rank',
    'offset',
    'parent',
  ]) {
    const { api, store } = await setup();
    const result = await (await child(api)).json();
    assert.equal(result.status, 'completed');
    const originalGet = store.get.bind(store);
    store.get = async (id) => {
      const found = await originalGet(id);
      if (mode === 'parent' && id === 'country')
        found.record.month = '2026-09-01';
      if (id !== 'accounts') return found;
      const query = found.evidence.find(
        (item) => item.scope.metric === 'customer_country_mrr',
      );
      const calc = found.evidence.find((item) => item.content.largestLosses);
      if (mode === 'row') query.content.rows[0].mrrEurCents += 1;
      if (mode === 'scope') query.scope.filters = { customerIds: ['outside'] };
      if (mode === 'link') calc.content.inputEvidenceIds[0] = 'missing';
      if (mode === 'total') calc.content.currentMrrEurCents += 1;
      if (mode === 'rank') calc.content.largestLosses = [];
      if (mode === 'offset') calc.content.positiveOffsetsEurCents += 1;
      return found;
    };
    assert.equal(
      (await api.fetch(request('accounts/answer'))).status,
      422,
      mode,
    );
  }
});

test('synthetic customer tools run only after reservation; invalid parents and scope never execute', async () => {
  const { MrrDeclineInvestigationService } =
    await import('@executive-bi/investigations');
  const { TrustedMrrService } = await import('@executive-bi/metrics');
  const dependencies = await loadSyntheticMrrDeclineDependencies();
  const metrics = new TrustedMrrService({
    getMonth: async (month) =>
      dependencies.snapshot.rows.filter((row) => row.month === month),
    coverage: async (month) =>
      dependencies.snapshot.coverage.find((item) => item.month === month) ?? {
        status: 'unavailable',
        freshness: dependencies.snapshot.freshness,
      },
    freshness: async () => dependencies.snapshot.freshness,
  });
  const store = new InMemoryInvestigationStore();
  let calls = 0;
  const service = new MrrDeclineInvestigationService(
    {
      compareMrr: metrics.compareMrr.bind(metrics),
      getMrrMovement: metrics.getMrrMovement.bind(metrics),
      getCustomerMrrMovement: metrics.getCustomerMrrMovement.bind(metrics),
      breakdownMrr: metrics.breakdownMrr.bind(metrics),
      getMrrTrend: metrics.getMrrTrend.bind(metrics),
      compareCountryMrr: metrics.compareCountryMrr.bind(metrics),
      searchCompanyKnowledge: async () => ({
        status: 'ok',
        hits: [],
        warnings: [],
      }),
      getCustomerCountryContributions: async (input) => {
        calls++;
        const reserved = await store.get('accounts');
        assert.equal(reserved.plan.maximumToolCalls, 1);
        assert.equal(reserved.record, undefined);
        return metrics.getCustomerCountryContributions(input);
      },
    },
    store,
  );
  await service.start(
    {
      investigationId: 'root',
      month: '2026-08-01',
    },
    admin,
    'synthetic_admin',
  );
  await service.followUp(
    'root',
    'synthetic_admin',
    {
      investigationId: 'country',
      kind: 'mrr_country_follow_up',
    },
    admin,
  );
  for (const [parent, userId, input] of [
    ['root', 'synthetic_admin', { investigationId: 'bad', country: 'DE' }],
    [
      'country',
      'synthetic_colleague',
      { investigationId: 'bad', country: 'DE' },
    ],
    ['country', 'synthetic_admin', { investigationId: 'bad', country: 'XX' }],
    [
      'country',
      'synthetic_admin',
      { investigationId: 'bad', country: 'DE', filters: {} },
    ],
  ]) {
    await service.followUp(
      parent,
      userId,
      { kind: 'mrr_customer_follow_up', ...input },
      admin,
    );
    assert.equal(await store.get('bad'), undefined);
    assert.equal(calls, 0);
  }
  const result = await service.followUp(
    'country',
    'synthetic_admin',
    {
      kind: 'mrr_customer_follow_up',
      investigationId: 'accounts',
      country: 'DE',
    },
    admin,
  );
  assert.equal(result.status, 'completed');
  assert.equal(calls, 1);
  const originalGet = store.get.bind(store);
  store.get = async (id) => {
    const found = await originalGet(id);
    if (id === 'country') found.record.status = 'blocked';
    return found;
  };
  assert.equal(
    (
      await service.followUp(
        'country',
        'synthetic_admin',
        {
          kind: 'mrr_customer_follow_up',
          investigationId: 'bad',
          country: 'DE',
        },
        admin,
      )
    ).status,
    'invalid_parent',
  );
  assert.equal(await store.get('bad'), undefined);
  assert.equal(calls, 1);
});

test('synthetic unusable country evidence retains a blocked child without tools', async () => {
  const { dependencies, store } = await setup();
  const original = store.get.bind(store);
  store.get = async (id) => {
    const stored = await original(id);
    if (id === 'country') stored.evidence[0].content.totalMrrEurCents = 1;
    return stored;
  };
  const response = await child(
    signedIn(createMrrDeclineApi(dependencies, new MemoryAccess(), store)),
  );
  assert.equal(response.status, 422);
  const { record } = await response.json();
  assert.equal(record.status, 'blocked');
  assert.equal(record.country, 'DE');
  assert.equal('evidenceRoles' in record, false);
  assert.deepEqual(record.warnings, [
    'parent_evidence_unavailable',
    'customer_contributions_unavailable_or_not_reconciled',
  ]);
  // No metric tool ran, and the parent's evidence is linked, not copied.
  assert.deepEqual(record.evidenceIds, []);
  assert.equal(record.parentInvestigationId, 'country');
});
