import assert from 'node:assert/strict';
import test from 'node:test';

import {
  InMemoryInvestigationStore,
  synthesizeMrrDeclineAnswer,
  MrrDeclineInvestigationService,
} from '../dist/index.js';
import { TrustedMrrService } from '../../metrics/dist/index.js';
import { createCompanyKnowledgeSearch } from '../../retrieval/dist/index.js';

const admin = { role: 'admin', customerIds: [] };

function evidence(id, integrity = 'valid') {
  return {
    evidenceId: id,
    type: 'calculation',
    source: 'synthetic_test',
    sourceRef: id,
    observedAt: '2026-08-31T00:00:00Z',
    retrievedAt: '2026-09-01T00:00:00Z',
    scope: {},
    content: {},
    freshness: '2026-09-01T00:00:00Z',
    integrity,
  };
}

function ok(value, id, warnings = []) {
  return { status: 'ok', value, evidence: [evidence(id)], warnings };
}

function fixtureTools(overrides = {}) {
  const calls = [];
  const tools = {
    async compareMrr(input) {
      calls.push(['compareMrr', input]);
      return ok({ absoluteChangeEurCents: -170_000 }, 'compare');
    },
    async getMrrMovement(input) {
      calls.push(['getMrrMovement', input]);
      return ok({ reconciles: true }, 'movement');
    },
    async getCustomerMrrMovement(input) {
      calls.push(['getCustomerMrrMovement', input]);
      return ok(
        {
          rows: [
            { customerId: 'cust_churn', mrrChangeEurCents: -240_000 },
            { customerId: 'cust_contract', mrrChangeEurCents: -10_000 },
            { customerId: 'cust_expand', mrrChangeEurCents: 20_000 },
          ],
        },
        'customers',
      );
    },
    async breakdownMrr(input) {
      calls.push(['breakdownMrr', input]);
      return ok({ reconciles: true }, 'breakdown');
    },
    async getMrrTrend(input) {
      calls.push(['getMrrTrend', input]);
      return ok({}, 'trend');
    },
    async searchCompanyKnowledge(input) {
      calls.push(['searchCompanyKnowledge', input]);
      return {
        status: 'ok',
        hits: [{ evidence: evidence('knowledge') }],
        warnings: [],
      };
    },
    ...overrides,
  };
  return { tools, calls };
}

test('runs the fixed MRR-decline plan with scoped evidence and retained context', async () => {
  const fixture = fixtureTools();
  const service = new MrrDeclineInvestigationService(fixture.tools);

  const result = await service.start(
    {
      investigationId: 'investigation_2026_08',
      month: '2026-08-01',
      permittedCustomerIds: ['cust_churn', 'cust_contract'],
    },
    admin,
    'synthetic_admin',
  );

  assert.equal(result.status, 'completed');
  assert.deepEqual(result.record, {
    investigationId: 'investigation_2026_08',
    kind: 'mrr_decline',
    month: '2026-08-01',
    permittedCustomerIds: ['cust_churn', 'cust_contract'],
    plan: {
      investigationId: 'investigation_2026_08',
      steps: [
        'compare_mrr',
        'get_mrr_movement',
        'get_customer_mrr_movement',
        'breakdown_mrr_by_plan',
        'get_mrr_trend',
        'search_company_knowledge',
      ],
      maximumToolCalls: 6,
    },
    status: 'completed',
    evidenceIds: [
      'compare',
      'movement',
      'customers',
      'breakdown',
      'trend',
      'knowledge',
    ],
    warnings: [],
    driverCustomerIds: ['cust_churn', 'cust_contract'],
  });
  assert.deepEqual(fixture.calls, [
    [
      'compareMrr',
      {
        month: '2026-08-01',
        filters: { customerIds: ['cust_churn', 'cust_contract'] },
      },
    ],
    [
      'getMrrMovement',
      {
        month: '2026-08-01',
        filters: { customerIds: ['cust_churn', 'cust_contract'] },
      },
    ],
    [
      'getCustomerMrrMovement',
      {
        month: '2026-08-01',
        filters: { customerIds: ['cust_churn', 'cust_contract'] },
        limit: 5,
      },
    ],
    [
      'breakdownMrr',
      {
        month: '2026-08-01',
        filters: { customerIds: ['cust_churn', 'cust_contract'] },
        groupBy: 'plan',
      },
    ],
    [
      'getMrrTrend',
      {
        month: '2026-08-01',
        filters: { customerIds: ['cust_churn', 'cust_contract'] },
      },
    ],
    [
      'searchCompanyKnowledge',
      {
        query: 'cancelled pricing payment support',
        customerIds: ['cust_churn', 'cust_contract'],
        limit: 5,
      },
    ],
  ]);
});

test('blocks on unreconciled movement without looking for a convenient narrative', async () => {
  const fixture = fixtureTools({
    async getMrrMovement(input) {
      fixture.calls.push(['getMrrMovement', input]);
      return ok({ reconciles: false }, 'movement-invalid');
    },
  });
  const service = new MrrDeclineInvestigationService(fixture.tools);

  const result = await service.start(
    {
      investigationId: 'unreconciled',
      month: '2026-08-01',
    },
    admin,
    'synthetic_admin',
  );

  assert.equal(result.status, 'blocked');
  assert.deepEqual(result.record?.evidenceIds, ['compare', 'movement-invalid']);
  assert.deepEqual(result.warnings, ['mrr_movement_not_reconciled']);
  assert.deepEqual(
    fixture.calls.map(([name]) => name),
    ['compareMrr', 'getMrrMovement'],
  );
});

test('keeps incomplete breakdowns as limitations when required evidence is valid', async () => {
  const fixture = fixtureTools({
    async breakdownMrr(input) {
      fixture.calls.push(['breakdownMrr', input]);
      return ok({ reconciles: false }, 'breakdown', [
        'missing_breakdown_dimension',
      ]);
    },
  });
  const service = new MrrDeclineInvestigationService(fixture.tools);

  const result = await service.start(
    {
      investigationId: 'incomplete-breakdown',
      month: '2026-08-01',
    },
    admin,
    'synthetic_admin',
  );

  assert.equal(result.status, 'completed');
  assert.deepEqual(result.warnings, [
    'missing_breakdown_dimension',
    'mrr_breakdown_incomplete',
  ]);
});

test('rejects malformed and duplicate requests before starting tools', async () => {
  const fixture = fixtureTools();
  const service = new MrrDeclineInvestigationService(fixture.tools);

  const malformed = await service.start(
    {
      investigationId: 'bad scope',
      month: '2026-08',
      extra: true,
    },
    admin,
    'synthetic_admin',
  );
  assert.equal(malformed.status, 'invalid_request');
  assert.equal(fixture.calls.length, 0);

  const duplicateScope = await service.start(
    {
      investigationId: 'duplicate-scope',
      month: '2026-08-01',
      permittedCustomerIds: ['cust_a', 'cust_a'],
    },
    admin,
    'synthetic_admin',
  );
  assert.equal(duplicateScope.status, 'invalid_request');
  assert.equal(fixture.calls.length, 0);

  await service.start(
    { investigationId: 'one-time', month: '2026-08-01' },
    admin,
    'synthetic_admin',
  );
  const duplicate = await service.start(
    {
      investigationId: 'one-time',
      month: '2026-08-01',
    },
    admin,
    'synthetic_admin',
  );
  assert.equal(duplicate.status, 'conflict');
  assert.match(duplicate.error ?? '', /already been used/);
  assert.equal(fixture.calls.length, 6);
  assert.equal(
    (await service.followUp('missing', 'missing', {}, admin)).status,
    'not_found',
  );
});

test('retains evidence across service instances and enforces owner and exact follow-up scope', async () => {
  const fixture = fixtureTools();
  const store = new InMemoryInvestigationStore();
  const result = await new MrrDeclineInvestigationService(
    fixture.tools,
    store,
  ).start(
    {
      investigationId: 'persistent-context',
      month: '2026-08-01',
      permittedCustomerIds: ['cust_churn'],
    },
    admin,
    'synthetic_admin',
  );
  assert.equal(result.status, 'completed');
  const service = new MrrDeclineInvestigationService(fixture.tools, store);
  const found = await service.getInvestigation(
    'persistent-context',
    'synthetic_admin',
  );
  assert.equal(found.status, 'ok');
  assert.equal(found.evidence.length, result.record.evidenceIds.length);
  assert.equal(
    (await service.getInvestigation('persistent-context', 'other')).status,
    'not_found',
  );
  assert.equal(found.record.month, '2026-08-01');
  assert.deepEqual(found.record.permittedCustomerIds, ['cust_churn']);
  const continueWith = (userId, change) =>
    service.followUp(
      'persistent-context',
      userId,
      {
        kind: 'customer_churn_follow_up',
        investigationId: 'child',
        ...change,
      },
      admin,
    );
  for (const kind of [undefined, 'mrr_decline', 'constructor'])
    assert.match(
      (await continueWith('synthetic_admin', { kind })).error,
      /Choose a follow-up kind/,
    );
  assert.equal((await continueWith('other')).status, 'not_found');
  assert.equal(await store.get('child'), undefined);
  assert.equal(fixture.calls.length, 6);
});

test('reserves an ID before tools and blocks safely when a tool throws', async () => {
  const fixture = fixtureTools({
    async compareMrr() {
      throw new Error('private upstream detail');
    },
  });
  const store = new InMemoryInvestigationStore();
  const service = new MrrDeclineInvestigationService(fixture.tools, store);
  const first = await service.start(
    {
      investigationId: 'failed-tool',
      month: '2026-08-01',
    },
    admin,
    'synthetic_admin',
  );
  assert.equal(first.status, 'blocked');
  assert.deepEqual(first.warnings, [
    'tool_execution_failed',
    'mrr_comparison_unavailable',
  ]);
  assert.equal(first.error, undefined);
  assert.equal(
    (await service.getInvestigation('failed-tool', 'synthetic_admin')).status,
    'ok',
  );
  assert.equal(
    (
      await service.followUp(
        'failed-tool',
        'synthetic_admin',
        { kind: 'customer_churn_follow_up', investigationId: 'child' },
        admin,
      )
    ).status,
    'invalid_parent',
  );
  const duplicate = await new MrrDeclineInvestigationService(
    fixture.tools,
    store,
  ).start(
    { investigationId: 'failed-tool', month: '2026-08-01' },
    admin,
    'synthetic_admin',
  );
  assert.equal(duplicate.status, 'conflict');
});

test('composes trusted metric and knowledge capabilities without generated claims', async () => {
  const july = [
    subscription('cust_churn', '2026-07-01', 240_000),
    subscription('cust_steady', '2026-07-01', 100_000),
  ];
  const august = [
    subscription('cust_churn', '2026-08-01', 0),
    subscription('cust_steady', '2026-08-01', 100_000),
  ];
  let evidenceId = 0;
  const metrics = new TrustedMrrService(
    {
      async getMonth(month) {
        return month === '2026-07-01'
          ? july
          : month === '2026-08-01'
            ? august
            : [];
      },
      async coverage() {
        return { status: 'complete', freshness: '2026-09-01T08:00:00Z' };
      },
      async freshness() {
        return '2026-09-01T08:00:00Z';
      },
      async months() {
        return ['2026-07-01', '2026-08-01'].map((month) => ({
          month,
          status: 'complete',
        }));
      },
      async monthlyMrr() {
        return [
          { month: '2026-07-01', mrrEurCents: 340_000 },
          { month: '2026-08-01', mrrEurCents: 100_000 },
        ];
      },
    },
    { nextEvidenceId: (prefix) => `${prefix}-${++evidenceId}` },
  );
  const knowledge = createCompanyKnowledgeSearch([
    {
      documentId: 'sales-review',
      title: 'Synthetic sales review',
      source: 'synthetic_knowledge',
      observedAt: '2026-08-20T12:00:00Z',
      freshness: '2026-09-01T08:00:00Z',
      customerIds: ['cust_churn'],
      access: { audience: 'customers', customerIds: ['cust_churn'] },
      content:
        'The customer cancelled after a pricing discussion and payment-support escalation.',
    },
  ]);
  const service = new MrrDeclineInvestigationService({
    compareMrr: (input) => metrics.compareMrr(input),
    getMrrMovement: (input) => metrics.getMrrMovement(input),
    getCustomerMrrMovement: (input) => metrics.getCustomerMrrMovement(input),
    breakdownMrr: (input) => metrics.breakdownMrr(input),
    getMrrTrend: (input) => metrics.getMrrTrend(input),
    searchCompanyKnowledge: (input, viewer) => knowledge.search(input, viewer),
  });

  const result = await service.start(
    {
      investigationId: 'composed-services',
      month: '2026-08-01',
    },
    admin,
    'synthetic_admin',
  );

  assert.equal(result.status, 'completed');
  assert.deepEqual(result.record?.driverCustomerIds, ['cust_churn']);
  assert.equal(result.record?.evidenceIds.length, 10);
  assert.deepEqual(result.warnings, []);
  const found = await service.getInvestigation(
    'composed-services',
    'synthetic_admin',
  );
  const answer = synthesizeMrrDeclineAnswer(found.record, found.evidence);
  assert.equal(answer.status, 'ok');
  assert.match(
    answer.answer.answer.text,
    /^MRR fell €2,400 \(70\.6%\) in August\.$/,
  );
  assert.equal(answer.answer.context.length, 1);
  const contextEvidence = found.evidence.find(
    (item) => item.type === 'document_chunk',
  );
  assert.equal(answer.answer.context[0].text, contextEvidence.content.excerpt);
  const breakdown = found.evidence.find(
    (item) => item.scope.groupBy === 'plan',
  );
  assert.deepEqual(answer.answer.chart.data, breakdown.content.rows);
  assert.equal(answer.answer.chart.sourceEvidenceId, breakdown.evidenceId);
  assert.equal(answer.answer.chart.reconciles, true);
  const invalid = structuredClone(found.evidence);
  invalid.find((item) => item.scope.groupBy === 'plan').content.rows[0]
    .mrrEurCents++;
  const invalidChart = synthesizeMrrDeclineAnswer(found.record, invalid);
  assert.equal(invalidChart.status, 'ok');
  assert.equal(invalidChart.answer.chart, undefined);
  assert.deepEqual(
    synthesizeMrrDeclineAnswer(found.record, found.evidence),
    answer,
  );
  assert.deepEqual(answer.answer.recommendedNextStep.customerIds, [
    'cust_churn',
  ]);
  assert.deepEqual(
    found.evidence,
    (await service.getInvestigation('composed-services', 'synthetic_admin'))
      .evidence,
  );
});

function subscription(customerId, month, mrrEurCents) {
  return {
    customerId,
    customerName: `Synthetic ${customerId}`,
    subscriptionId: `${customerId}-subscription`,
    month,
    mrrEurCents,
    isActiveAtMonthEnd: mrrEurCents > 0,
    cancelledAt: null,
    plan: 'enterprise',
    country: 'DE',
    region: 'dach',
    industry: 'technology',
    companySize: 'mid_market',
  };
}
