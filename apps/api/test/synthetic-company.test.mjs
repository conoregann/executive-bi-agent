import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createSubscriptionMonthRepository } from '@executive-bi/analytics';
import { TrustedMrrService } from '@executive-bi/metrics';
import { createOperationalRepository } from '@executive-bi/operations';
import { generateCompany } from '../../../data/synthetic/generate-company.mjs';
import { createMrrDeclineApi } from '../dist/index.js';
import { MemoryAccess, signedIn } from './helpers/memory-access.mjs';

const { company, fixtures } = generateCompany();
const months = company.coverage.map((item) => item.month);

test('the synthetic company is reproducible and matches the committed fixtures', async () => {
  assert.deepEqual(generateCompany(), { company, fixtures });
  for (const [file, expected] of [
    ['subscription-month-2026.json', fixtures.subscriptionMonths],
    ['operations-2026.json', fixtures.operations],
  ])
    assert.deepEqual(
      JSON.parse(
        await readFile(
          new URL(`../../../data/synthetic/${file}`, import.meta.url),
          'utf8',
        ),
      ),
      expected,
      `${file} is out of date; run node data/synthetic/generate-company.mjs`,
    );
});

test('the synthetic company has 200 customers from January 2025', () => {
  assert.equal(company.customers.length, 200);
  for (const field of ['customerId', 'customerName'])
    assert.equal(
      new Set(company.customers.map((item) => item[field])).size,
      200,
    );
  assert.equal(months[0], '2025-01-01');
  assert.equal(months.at(-1), '2026-08-01');
  assert.equal(months.length, 20);
});

test('every complete month of the synthetic company reconciles and has customer changes', async () => {
  const metrics = new TrustedMrrService(
    createSubscriptionMonthRepository(company),
  );
  const seen = new Set();
  const incomplete = company.coverage
    .filter((item) => item.status !== 'complete')
    .map((item) => item.month);
  assert.deepEqual(incomplete, ['2025-12-01']);
  // A month is compared with the one before, so January cannot be used either.
  for (const month of months
    .slice(1)
    .filter((item) => !['2025-12-01', '2026-01-01'].includes(item))) {
    const movement = await metrics.getMrrMovement({ month });
    assert.equal(movement.status, 'ok');
    assert.equal(movement.value.reconciles, true, month);
    const customers = await metrics.getCustomerMrrMovement({
      month,
      limit: 100,
    });
    assert.ok(customers.value.rows.length > 0, month);
    for (const row of customers.value.rows) seen.add(row.movement);
  }
  assert.deepEqual([...seen].sort(), [
    'churn',
    'contraction',
    'expansion',
    'new',
  ]);
});

test('every investigation completes for the whole synthetic company', async () => {
  const api = signedIn(
    createMrrDeclineApi(
      { snapshot: company, documents: [] },
      new MemoryAccess(),
      undefined,
      createOperationalRepository(company.operations),
    ),
  );
  const send = async (path, body) => {
    const response = await api.fetch(
      new Request(`http://api.test/v1/investigations${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    assert.equal(response.status, body ? 201 : 200, path);
    return response.json();
  };
  await send('', { investigationId: 'mrr', month: '2026-08-01' });
  for (const [parent, kind, fields] of [
    ['mrr', 'mrr_country_follow_up'],
    ['mrr_country_follow_up', 'mrr_customer_follow_up', { country: 'DE' }],
    ['mrr', 'customer_churn_follow_up'],
    [
      'mrr',
      'mrr_cross_source',
      { question: 'Investigate revenue losses across sources' },
    ],
  ]) {
    await send(`/${parent}/follow-ups`, {
      kind,
      investigationId: kind,
      ...fields,
    });
    assert.equal((await send(`/${kind}/answer`)).status, 'ok', kind);
  }
  const { answer } = await send('/mrr/answer');
  assert.match(JSON.stringify(answer.drivers), /cust_acme/u);
});
