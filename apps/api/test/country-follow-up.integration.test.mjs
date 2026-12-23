import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createMrrDeclineApi,
  createSyntheticMrrDeclineApi,
  loadSyntheticMrrDeclineDependencies,
} from '../dist/index.js';
import { InMemoryInvestigationStore } from '@executive-bi/investigations';
import { MemoryAccess, signedIn } from './helpers/memory-access.mjs';

function request(path, body) {
  return new Request(`http://api.test/v1/investigations${path && `/${path}`}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function parent(api, id = 'parent', scope) {
  const response = await api.fetch(
    request('', {
      investigationId: id,
      month: '2026-08-01',
      ...(scope ? { permittedCustomerIds: scope } : {}),
    }),
  );
  assert.equal(response.status, 201);
  return response.json();
}

test('synthetic country follow-up compares both months, retains own evidence and survives API restart without changing parent', async () => {
  const store = new InMemoryInvestigationStore();
  const api = signedIn(
    await createSyntheticMrrDeclineApi(new MemoryAccess(), store),
  );
  const original = await parent(api);
  const response = await api.fetch(
    request('parent/follow-ups', {
      kind: 'mrr_country_follow_up',
      investigationId: 'countries',
      question: 'Break that down by country.',
    }),
  );
  assert.equal(response.status, 201);
  const follow = await response.json();
  const restarted = signedIn(
    await createSyntheticMrrDeclineApi(new MemoryAccess(), store),
  );
  const answerResponse = await restarted.fetch(request('countries/answer'));
  assert.equal(answerResponse.status, 200);
  const { answer } = await answerResponse.json();
  assert.equal(answer.comparison.previousMonth, '2026-07-01');
  assert.equal(answer.comparison.currentMonth, '2026-08-01');
  assert.equal(answer.comparison.mrrChangeEurCents, -170000);
  for (const key of [
    'previousMrrEurCents',
    'currentMrrEurCents',
    'mrrChangeEurCents',
  ])
    assert.equal(
      answer.comparison.rows.reduce((sum, row) => sum + row[key], 0),
      answer.comparison[key],
    );
  assert.equal(answer.sourceEvidenceIds.length, 3);
  for (const id of answer.evidence.map((item) => item.evidenceId))
    assert.equal(
      (await restarted.fetch(request(`countries/evidence/${id}`))).status,
      200,
    );
  assert.deepEqual(
    (await (await restarted.fetch(request('parent'))).json()).record,
    original.record,
  );
  assert.deepEqual(
    (await (await restarted.fetch(request('countries'))).json()).record,
    follow.record,
  );
  assert.equal(
    (
      await restarted.fetch(
        request(`countries/evidence/${original.record.evidenceIds[0]}`),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await api.fetch(
        request('parent/follow-ups', {
          kind: 'mrr_country_follow_up',
          investigationId: 'countries',
        }),
      )
    ).status,
    409,
  );
});

test('scope is inherited and unsupported constraints run no country tools', async () => {
  const api = signedIn(await createSyntheticMrrDeclineApi(new MemoryAccess()));
  await parent(api, 'scoped', ['cust_acme']);
  for (const question of [
    'Break that down by country for Germany',
    'Break that down by country in September 2026',
    'Break ARR down by country',
    'Break that down by country and plan',
  ]) {
    const rejected = await api.fetch(
      request('scoped/follow-ups', {
        kind: 'mrr_country_follow_up',
        investigationId: 'nope',
        question,
      }),
    );
    assert.equal(rejected.status, 422);
    assert.equal((await rejected.json()).status, 'unsupported');
  }
  for (const extra of [
    { month: '2026-09-01' },
    { permittedCustomerIds: ['cust_beta'] },
  ])
    assert.equal(
      (
        await api.fetch(
          request('scoped/follow-ups', {
            kind: 'mrr_country_follow_up',
            investigationId: 'nope',
            ...extra,
          }),
        )
      ).status,
      400,
    );
  const follow = await (
    await api.fetch(
      request('scoped/follow-ups', {
        kind: 'mrr_country_follow_up',
        investigationId: 'nope',
      }),
    )
  ).json();
  assert.equal(follow.status, 'completed');
  const { answer } = await (await api.fetch(request('nope/answer'))).json();
  assert.deepEqual(answer.permittedCustomerIds, ['cust_acme']);
  assert.equal(answer.comparison.mrrChangeEurCents, -240000);
  for (const item of answer.evidence.filter(
    (item) => item.type === 'metric_query',
  ))
    assert.deepEqual(item.scope.filters.customerIds, ['cust_acme']);
});

test('country migration is presented as a change in totals', async () => {
  const dependencies = await loadSyntheticMrrDeclineDependencies();
  const snapshot = structuredClone(dependencies.snapshot);
  for (const row of snapshot.rows.filter(
    (row) => row.customerId === 'cust_acme',
  ))
    row.country = row.month === '2026-07-01' ? 'DE' : 'GB';
  const api = signedIn(
    createMrrDeclineApi({ ...dependencies, snapshot }, new MemoryAccess()),
  );
  await parent(api);
  const follow = await (
    await api.fetch(
      request('parent/follow-ups', {
        kind: 'mrr_country_follow_up',
        investigationId: 'countries',
      }),
    )
  ).json();
  assert.equal(follow.status, 'completed');
  const { answer } = await (
    await api.fetch(request('countries/answer'))
  ).json();
  assert.equal(answer.comparison.missingDimensions, false);
  assert.match(answer.limitations.join(' '), /not churn or acquisition/);
});

test('changed or unavailable analytics block and retain follow-ups without an answer', async () => {
  const dependencies = await loadSyntheticMrrDeclineDependencies();
  for (const missing of [true, false]) {
    const store = new InMemoryInvestigationStore();
    const api = signedIn(
      createMrrDeclineApi(dependencies, new MemoryAccess(), store),
    );
    const original = await parent(api);
    const snapshot = structuredClone(dependencies.snapshot);
    if (missing)
      snapshot.rows = snapshot.rows.filter((row) => row.month !== '2026-07-01');
    else
      snapshot.rows.find(
        (row) => row.month === '2026-07-01' && row.isActiveAtMonthEnd,
      ).mrrEurCents += 100;
    const changed = signedIn(
      createMrrDeclineApi(
        { ...dependencies, snapshot },
        new MemoryAccess(),
        store,
      ),
    );
    const response = await changed.fetch(
      request('parent/follow-ups', {
        kind: 'mrr_country_follow_up',
        investigationId: 'blocked',
      }),
    );
    assert.equal(response.status, 422);
    const follow = await response.json();
    assert.equal(follow.status, 'blocked');
    const restarted = signedIn(
      createMrrDeclineApi(dependencies, new MemoryAccess(), store),
    );
    assert.equal(
      (await restarted.fetch(request('blocked/answer'))).status,
      422,
    );
    assert.equal((await restarted.fetch(request('blocked'))).status, 200);
    assert.deepEqual(
      (await (await restarted.fetch(request('parent'))).json()).record,
      original.record,
    );
  }
});

test('unknown parents, unsupported wording and invalid parents cannot reserve or run tools; missing dimensions remain inspectable', async () => {
  const { MrrDeclineApi } = await import('../dist/index.js');
  const { MrrDeclineInvestigationService } =
    await import('@executive-bi/investigations');
  const { TrustedMrrService } = await import('@executive-bi/metrics');
  const dependencies = await loadSyntheticMrrDeclineDependencies();
  const rows = structuredClone(dependencies.snapshot.rows);
  for (const row of rows.filter((row) => row.customerId === 'cust_acme'))
    row.country = '';
  // Labeled synthetic controlled repository: adapter validation remains strict.
  const metrics = new TrustedMrrService({
    getMonth: async (month) => rows.filter((row) => row.month === month),
    coverage: async (month) =>
      dependencies.snapshot.coverage.find((item) => item.month === month) ?? {
        status: 'unavailable',
        freshness: '2026-09-01T08:00:00Z',
      },
    freshness: async () => '2026-09-01T08:00:00Z',
  });
  let calls = 0;
  const store = new InMemoryInvestigationStore();
  let reservations = 0;
  const reserve = store.reserve.bind(store);
  store.reserve = async (...args) => {
    reservations++;
    return reserve(...args);
  };
  const service = new MrrDeclineInvestigationService(
    {
      compareMrr: metrics.compareMrr.bind(metrics),
      getMrrMovement: metrics.getMrrMovement.bind(metrics),
      getCustomerMrrMovement: metrics.getCustomerMrrMovement.bind(metrics),
      breakdownMrr: metrics.breakdownMrr.bind(metrics),
      getMrrTrend: metrics.getMrrTrend.bind(metrics),
      searchCompanyKnowledge: async () => ({
        status: 'ok',
        hits: [],
        warnings: [],
      }),
      compareCountryMrr: async (input) => {
        calls++;
        return metrics.compareCountryMrr(input);
      },
    },
    store,
  );
  const api = signedIn(new MrrDeclineApi(service, new MemoryAccess()));
  await parent(api);
  const before = reservations;
  for (const [path, body] of [
    [
      'unknown/follow-ups',
      { kind: 'mrr_country_follow_up', investigationId: 'bad' },
    ],
    [
      'parent/follow-ups',
      {
        kind: 'mrr_country_follow_up',
        investigationId: 'bad',
        question: 'Break that down by country in July',
      },
    ],
    [
      'parent/follow-ups',
      {
        kind: 'mrr_country_follow_up',
        investigationId: 'bad',
        permittedCustomerIds: ['outside'],
      },
    ],
  ])
    assert.ok((await api.fetch(request(path, body))).status >= 400);
  assert.equal(calls, 0);
  assert.equal(reservations, before);
  const response = await api.fetch(
    request('parent/follow-ups', {
      kind: 'mrr_country_follow_up',
      investigationId: 'country',
    }),
  );
  assert.equal(response.status, 201);
  const { answer } = await (await api.fetch(request('country/answer'))).json();
  assert.equal(answer.comparison.missingDimensions, true);
  assert.ok(
    answer.comparison.rows.some(
      (row) =>
        row.country === null &&
        row.previousMrrEurCents === 240000 &&
        row.currentMrrEurCents === 0,
    ),
  );
  const childParent = await api.fetch(
    request('country/follow-ups', {
      kind: 'mrr_country_follow_up',
      investigationId: 'nested',
    }),
  );
  assert.equal((await childParent.json()).status, 'invalid_parent');
  assert.equal(calls, 1);
  assert.equal(reservations, before + 1);
  await (
    await api.fetch(
      request('', {
        investigationId: 'blocked-parent',
        month: '2026-05-01',
      }),
    )
  ).json();
  const blockedParent = await api.fetch(
    request('blocked-parent/follow-ups', {
      kind: 'mrr_country_follow_up',
      investigationId: 'nested',
    }),
  );
  assert.equal((await blockedParent.json()).status, 'invalid_parent');
  assert.equal(calls, 1);
  assert.equal(reservations, before + 2);
});
