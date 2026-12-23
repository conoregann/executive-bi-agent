import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createMrrDeclineApi,
  createSyntheticMrrDeclineApi,
  loadSyntheticMrrDeclineDependencies,
} from '../dist/index.js';
import {
  InMemoryInvestigationStore,
  synthesizeMrrDeclineAnswer,
} from '../../../packages/investigations/dist/index.js';
import { investigationAnswerSchema } from '../../../packages/schemas/dist/index.js';
import { MemoryAccess, signedIn } from './helpers/memory-access.mjs';

async function syntheticInvestigation(options = {}) {
  const store = new InMemoryInvestigationStore();
  const api = signedIn(
    await createSyntheticMrrDeclineApi(new MemoryAccess(), store),
  );
  const created = await api.fetch(
    new Request('http://api.test/v1/investigations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        investigationId: 'synthetic-answer',
        month: '2026-08-01',
        ...options,
      }),
    }),
  );
  const body = await created.json();
  const url = 'http://api.test/v1/investigations/synthetic-answer/answer';
  return { api, store, body, url };
}

test('returns a deterministic executive answer with inspectable metric and document citations', async () => {
  const { api, body, url } = await syntheticInvestigation();
  const response = await api.fetch(new Request(url));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(
    investigationAnswerSchema.safeParse(result.answer).success,
    true,
  );
  assert.deepEqual(Object.keys(result.answer).slice(2), [
    'answer',
    'summary',
    'drivers',
    'unknowns',
    'context',
    'limitations',
    'evidence',
    'chart',
    'waterfall',
    'trend',
    'recommendedNextStep',
  ]);
  assert.equal(result.answer.answer.text, 'MRR fell €1,700 (40.5%) in August.');
  assert.equal(
    result.answer.summary.text,
    'It went from €4,200 in July to €2,500 in August. The largest loss was Acme Industrial, which left.',
  );
  assert.deepEqual(result.answer.unknowns, [
    'Why these customers left or paid less.',
  ]);
  assert.equal(result.answer.context.length, 1);
  assert.match(result.answer.limitations.join(' '), /causal link.*unconfirmed/);
  assert.deepEqual(
    result.answer.recommendedNextStep.customerIds,
    body.record.driverCustomerIds,
  );
  for (const citation of result.answer.evidence) {
    const response = await api.fetch(
      new Request(
        `http://api.test/v1/investigations/synthetic-answer/evidence/${citation.evidenceId}`,
      ),
    );
    assert.equal(response.status, 200);
    const source = (await response.json()).evidence;
    assert.equal(source.sourceRef, citation.sourceRef);
    assert.equal(source.freshness, citation.freshness);
  }
  assert.deepEqual(await (await api.fetch(new Request(url))).json(), result);
});

test('preserves scoped metrics and driver recommendations', async () => {
  const { api, url } = await syntheticInvestigation({
    permittedCustomerIds: ['cust_riviera'],
  });
  const result = await (await api.fetch(new Request(url))).json();
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.answer.scope.permittedCustomerIds, ['cust_riviera']);
  assert.equal(result.answer.answer.text, 'MRR fell €100 (25%) in August.');
  assert.match(result.answer.summary.text, /€400 in July to €300 in August/);
  assert.deepEqual(result.answer.unknowns, [
    'Why Riviera Advisory paid less.',
    'What company documents say about these customers. None were found for these months.',
  ]);
  assert.deepEqual(result.answer.recommendedNextStep.customerIds, [
    'cust_riviera',
  ]);
  assert.deepEqual(result.answer.context, []);
  assert.match(
    result.answer.limitations.join(' '),
    /No usable company knowledge/,
  );
  assert.equal(
    (await api.fetch(new Request(url.replace('synthetic-answer', 'unknown'))))
      .status,
    404,
  );
  assert.equal(
    (await api.fetch(new Request(url, { method: 'POST' }))).status,
    404,
  );
});

test('blocked investigations cannot be presented as executive answers', async () => {
  const { api, url } = await syntheticInvestigation({
    month: '2026-05-01',
  });
  const response = await api.fetch(new Request(url));
  assert.equal(response.status, 422);
  assert.deepEqual(Object.keys(await response.json()), ['status', 'error']);
});

test('synthesis fails closed for absent, invalid, duplicated, wrong-period or broadened metric evidence', async () => {
  const { store } = await syntheticInvestigation({
    permittedCustomerIds: ['cust_acme'],
  });
  const stored = await store.get('synthetic-answer');
  assert.equal(
    synthesizeMrrDeclineAnswer(stored.record, stored.evidence).status,
    'ok',
  );
  for (const mutate of [
    (value) => {
      value.evidence[0].integrity = 'invalid';
    },
    (value) => {
      value.evidence[0].scope.month = '2026-09-01';
    },
    (value) => {
      value.evidence[0].scope.filters = {};
    },
    (value) => {
      value.evidence[0].content.mrrEurCents = Number.NaN;
    },
    (value) => {
      value.evidence[0].content.mrrEurCents = 123;
    },
    (value) => {
      value.evidence[2].content.inputEvidenceIds = ['missing'];
    },
    (value) => {
      value.evidence[5].content.reconciles = false;
    },
    (value) => {
      value.evidence[6].content.rows[0].customerId = 'outside_scope';
    },
    (value) => {
      value.evidence.push(value.evidence[0]);
    },
    (value) => {
      value.evidence.pop();
    },
  ]) {
    const value = structuredClone(stored);
    mutate(value);
    assert.equal(
      synthesizeMrrDeclineAnswer(value.record, value.evidence).status,
      'answer_unavailable',
    );
  }
});

test('invalid or out-of-scope document evidence is excluded without inventing context', async () => {
  const { store } = await syntheticInvestigation();
  const stored = await store.get('synthetic-answer');
  for (const mutate of [
    (item) => {
      item.integrity = 'invalid';
    },
    (item) => {
      item.scope.customerIds = ['outside_scope'];
    },
    (item) => {
      item.content.excerpt = '';
    },
  ]) {
    const value = structuredClone(stored);
    mutate(value.evidence.find((item) => item.type === 'document_chunk'));
    const result = synthesizeMrrDeclineAnswer(value.record, value.evidence);
    assert.equal(result.status, 'ok');
    assert.deepEqual(result.answer.context, []);
  }
});

test('zero baselines, increases and year boundaries retain truthful comparison wording', async () => {
  const dependencies = await loadSyntheticMrrDeclineDependencies();
  dependencies.snapshot.rows = dependencies.snapshot.rows
    .filter((row) => row.month !== '2026-06-01')
    .map((row) => ({
      ...row,
      month: row.month === '2026-07-01' ? '2025-12-01' : '2026-01-01',
      ...(row.month === '2026-07-01'
        ? { mrrEurCents: 0, isActiveAtMonthEnd: false }
        : {}),
    }));
  dependencies.snapshot.coverage = dependencies.snapshot.coverage
    .filter((item) => item.month !== '2026-06-01')
    .map((item) => ({
      ...item,
      month: item.month === '2026-07-01' ? '2025-12-01' : '2026-01-01',
    }));
  const api = signedIn(createMrrDeclineApi(dependencies, new MemoryAccess()));
  const created = await api.fetch(
    new Request('http://api.test/v1/investigations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        investigationId: 'synthetic-year-boundary',
        month: '2026-01-01',
      }),
    }),
  );
  assert.equal(created.status, 201);
  const response = await api.fetch(
    new Request(
      'http://api.test/v1/investigations/synthetic-year-boundary/answer',
    ),
  );
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.answer.answer.text, 'MRR rose €2,500 in January.');
  assert.equal(
    result.answer.summary.text,
    'It went from €0 in December to €2,500 in January. No customer left or paid less.',
  );
  assert.deepEqual(result.answer.unknowns, [
    'The change in percent, because MRR in December was zero.',
  ]);
  assert.deepEqual(result.answer.drivers, []);
  assert.ok(result.answer.limitations.includes('zero_comparison_denominator'));
  assert.doesNotMatch(result.answer.answer.text, /fell|declined|%|Infinity/);
});

test('an investigation or evidence ID named after a route keeps its own meaning', async () => {
  const api = signedIn(await createSyntheticMrrDeclineApi(new MemoryAccess()));
  const base = 'http://api.test/v1/investigations';
  for (const id of ['answer', 'follow-ups']) {
    const created = await api.fetch(
      new Request(base, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ investigationId: id, month: '2026-08-01' }),
      }),
    );
    const { record } = await created.json();
    const read = (path) => api.fetch(new Request(`${base}/${id}${path}`));
    assert.deepEqual((await (await read('')).json()).record, record);
    assert.equal((await read(`/evidence/${id}`)).status, 404);
    assert.equal((await read('/answer')).status, 200);
  }
});

test('synthetic chart copies immutable plan evidence and fails closed independently', async () => {
  const { store } = await syntheticInvestigation({
    permittedCustomerIds: ['cust_riviera'],
  });
  const stored = await store.get('synthetic-answer');
  const source = stored.evidence.find((item) => item.scope.groupBy === 'plan');
  const result = synthesizeMrrDeclineAnswer(stored.record, stored.evidence);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.answer.chart.data, source.content.rows);
  assert.deepEqual(result.answer.chart.permittedCustomerIds, ['cust_riviera']);
  assert.equal(result.answer.chart.data[0].mrrEurCents, 30000);
  assert.equal(result.answer.chart.sourceEvidenceId, source.evidenceId);
  for (const mutate of [
    (item) => {
      item.integrity = 'invalid';
    },
    (item) => {
      item.scope.filters = {};
    },
    (item) => {
      item.scope.month = '2026-07-01';
    },
    (item) => {
      item.content.rows[0].mrrEurCents = -1;
    },
    (item) => {
      item.content.rows.push(item.content.rows[0]);
    },
    (item) => {
      item.content.totalMrrEurCents = 123;
    },
  ]) {
    const changed = structuredClone(stored);
    mutate(changed.evidence.find((item) => item.scope.groupBy === 'plan'));
    const answer = synthesizeMrrDeclineAnswer(changed.record, changed.evidence);
    assert.equal(answer.status, 'ok');
    assert.equal(answer.answer.chart, undefined);
    assert.match(answer.answer.limitations.join(' '), /chart is unavailable/);
  }
  const missing = structuredClone(stored);
  missing.evidence = missing.evidence.filter(
    (item) => item.evidenceId !== source.evidenceId,
  );
  missing.record.evidenceIds = missing.record.evidenceIds.filter(
    (id) => id !== source.evidenceId,
  );
  assert.equal(
    synthesizeMrrDeclineAnswer(missing.record, missing.evidence).answer.chart,
    undefined,
  );
  const incomplete = structuredClone(stored);
  const item = incomplete.evidence.find(
    (item) => item.scope.groupBy === 'plan',
  );
  item.integrity = 'warning';
  item.content.reconciles = false;
  item.content.rows = [];
  item.content.groupedMrrEurCents = 0;
  item.content.unassignedMrrEurCents = 30000;
  const partial = synthesizeMrrDeclineAnswer(
    incomplete.record,
    incomplete.evidence,
  );
  assert.equal(partial.answer.chart.reconciles, false);
  assert.equal(partial.answer.chart.unassignedMrrEurCents, 30000);
});
