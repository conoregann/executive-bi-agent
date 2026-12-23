import assert from 'node:assert/strict';
import test from 'node:test';

import {
  mrrDeclineRecordSchema,
  mrrDeclineRequestSchema,
  investigationResponseSchema,
} from '../dist/index.js';

test('accepts only the narrow MRR-decline request shape', () => {
  const parsed = mrrDeclineRequestSchema.safeParse({
    investigationId: 'august-decline',
    month: '2026-08-01',
    permittedCustomerIds: ['cust_churn'],
  });

  assert.equal(parsed.success, true);
  assert.equal(
    mrrDeclineRequestSchema.safeParse({
      investigationId: 'august-decline',
      month: '2026-08',
      extra: 'not permitted',
    }).success,
    false,
  );
  assert.equal(
    mrrDeclineRequestSchema.safeParse({
      investigationId: 'dup',
      month: '2026-08-01',
      permittedCustomerIds: ['cust_a', 'cust_a'],
    }).success,
    false,
  );
});

test('requires a retained investigation record for terminal API results', () => {
  const parsed = investigationResponseSchema.safeParse({
    status: 'completed',
    record: {
      investigationId: 'august-decline',
      kind: 'mrr_decline',
      month: '2026-08-01',
      permittedCustomerIds: ['cust_churn'],
      plan: {
        investigationId: 'august-decline',
        steps: [
          'compare_mrr',
          'get_mrr_movement',
          'get_customer_mrr_movement',
          'breakdown_mrr_by_plan',
          'search_company_knowledge',
        ],
        maximumToolCalls: 5,
      },
      status: 'completed',
      evidenceIds: ['metric_1'],
      warnings: [],
      driverCustomerIds: ['cust_churn'],
    },
    warnings: [],
  });

  assert.equal(parsed.success, true);
  assert.equal(
    investigationResponseSchema.safeParse({ status: 'completed', warnings: [] })
      .success,
    false,
  );
});

test('reads plans saved before and after the trend step was added', () => {
  const record = (steps, maximumToolCalls = steps.length) => ({
    investigationId: 'august-decline',
    kind: 'mrr_decline',
    month: '2026-08-01',
    permittedCustomerIds: [],
    plan: { investigationId: 'august-decline', steps, maximumToolCalls },
    status: 'completed',
    evidenceIds: [],
    warnings: [],
    driverCustomerIds: [],
  });
  const metrics = [
    'compare_mrr',
    'get_mrr_movement',
    'get_customer_mrr_movement',
    'breakdown_mrr_by_plan',
  ];
  const accepts = (value) => mrrDeclineRecordSchema.safeParse(value).success;
  const before = [...metrics, 'search_company_knowledge'];
  const after = [...metrics, 'get_mrr_trend', 'search_company_knowledge'];
  assert.equal(accepts(record(before)), true);
  assert.equal(accepts(record(after)), true);
  assert.equal(accepts(record(after, 5)), false);
  assert.equal(accepts(record(metrics)), false);
});
