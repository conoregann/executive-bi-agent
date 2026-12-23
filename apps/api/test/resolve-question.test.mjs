import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { resolveQuestion } from '../dist/features/mrr/resolve-question.js';
import { createSyntheticMrrDeclineApi } from '../dist/index.js';
import { MemoryAccess, signedIn } from './helpers/memory-access.mjs';

const company = JSON.parse(
  await readFile(
    new URL('../../../data/synthetic/company.json', import.meta.url),
    'utf8',
  ),
);
const options = {
  customers: company.customers.map(({ customerId, customerName }) => ({
    customerId,
    customerName,
  })),
  // The first month has no month before it to compare with.
  months: company.coverage.map(({ month }, index) => ({
    month,
    available: index > 0,
  })),
};
const NOW = new Date('2026-09-27T12:00:00Z');
const read = (question, now = NOW, scope = options) =>
  resolveQuestion(question, scope, now);

test('reads the metric, month, customers, and follow-up of supported questions', () => {
  const losses = 'Investigate revenue losses across sources';
  const usage =
    'Did those accounts have support escalations or declining usage?';
  const pricing = 'What evidence supports a pricing-related explanation?';
  for (const [question, month, customerIds = [], followUp] of [
    ['Why did MRR fall in August 2026?', '2026-08-01'],
    [
      'Why has monthly recurring revenue declined during 2026-08?',
      '2026-08-01',
    ],
    ['why did mrr drop last month', '2026-08-01'],
    ['Can you explain the Aug 2026 MRR drop please?', '2026-08-01'],
    ['What drove MRR growth in 03/2026?', '2026-03-01'],
    ['Why did MRR fall in August 2026 compared with July?', '2026-08-01'],
    ['How did MRR change from December to January 2026?', '2026-01-01'],
    ['Which customers left in August 2026?', '2026-08-01'],
    [
      'Why did MRR fall in August 2026 for cust_acme?',
      '2026-08-01',
      ['cust_acme'],
    ],
    [
      'What was MRR for Acme Industrial and Berlin Legal in July 2026?',
      '2026-07-01',
      ['cust_acme', 'cust_berlin'],
    ],
    ['What was churn in August 2026?', '2026-08-01', [], 'churn'],
    ['How many customers left in August 2026?', '2026-08-01', [], 'churn'],
    [
      'Did MRR fall because of churn in August 2026?',
      '2026-08-01',
      [],
      'churn',
    ],
    [
      'Which countries lost the most MRR in August 2026?',
      '2026-08-01',
      [],
      'country',
    ],
    ['Break MRR down by country for August 2026', '2026-08-01', [], 'country'],
    ['Why did customers churn in August 2026?', '2026-08-01', [], losses],
    [
      'Why did Acme Industrial leave in August 2026?',
      '2026-08-01',
      ['cust_acme'],
      losses,
    ],
    [
      'Did support escalations lead to customers leaving in August 2026?',
      '2026-08-01',
      [],
      usage,
    ],
    ['Did pricing cause churn in August 2026?', '2026-08-01', [], pricing],
  ]) {
    const kinds = {
      churn: { kind: 'customer_churn_follow_up' },
      country: { kind: 'mrr_country_follow_up' },
    };
    const { customerIds: found, ...result } = read(question);
    assert.deepEqual(
      { ...result, customerIds: found?.toSorted() },
      {
        status: 'resolved',
        question,
        metric: 'mrr',
        month,
        comparison: 'previous_period',
        responseMode: 'investigation',
        customerIds,
        ...(followUp
          ? {
              followUp: kinds[followUp] ?? {
                kind: 'mrr_cross_source',
                question: followUp,
              },
            }
          : {}),
      },
    );
  }
  assert.equal(
    read('Why did MRR drop in last month?', new Date('2026-01-01T00:00:00Z'))
      .month,
    '2025-12-01',
  );
});

const CHANGE = 'Why did MRR change in August 2026?';
const CHURN = 'What was customer churn in August 2026?';
const COUNTRIES =
  'Which countries did the MRR change come from in August 2026?';

test('asks when a question is ambiguous', () => {
  for (const [question, message, choices] of [
    [
      'Why did MRR fall in August?',
      /Which year/,
      [CHANGE, 'Why did MRR change in August 2025?'],
    ],
    [
      'What changed in MRR from July to August?',
      /Which year/,
      [CHANGE, 'Why did MRR change in August 2025?'],
    ],
    ['Why did MRR fall in 2026-13?', /Which month/],
    ['Why did MRR fall in yesterday?', /Which month/],
    ['Why did MRR fall?', /Which month/],
    [
      'Which segment drove the MRR decline in August 2026?',
      /segment/,
      [COUNTRIES, CHANGE],
    ],
    [
      'Which segment drove the MRR decline in May?',
      /segment/,
      [
        'Which countries did the MRR change come from in May 2026?',
        'Why did MRR change in May 2026?',
      ],
    ],
    [
      'Which countries had the most churn in August 2026?',
      /first/,
      [COUNTRIES, CHURN],
    ],
    ['Why did revenue fall in August 2026?', /recurring revenue/, [CHANGE]],
    [
      'Why did MRR change for Acme in August 2026?',
      /Which customer/,
      ['Why did MRR change in August 2026 for Acme Industrial?'],
    ],
    ['Why did MRR change for Aldermoor in August 2026?', /full name/],
    ['What was MRR in January 2025?', /not enough data/, [CHANGE]],
  ]) {
    const result = read(question);
    assert.equal(result.status, 'clarification_required', question);
    assert.match(result.message, message);
    if (choices) assert.deepEqual(result.choices, choices, question);
  }
});

test('names what cannot be answered and never drops it silently', () => {
  for (const [question, message, choices] of [
    [
      'Why did ARR fall in August 2026?',
      /^ARR is not available/,
      [CHANGE, CHURN],
    ],
    [
      'What was net revenue retention in August 2026?',
      /^Retention/,
      [CHANGE, CHURN],
    ],
    ['Did MRR churn rise in August 2026?', /^MRR churn rate/, [CHANGE, CHURN]],
    [
      'How did widgets do in August 2026?',
      /no available metric/,
      [CHANGE, CHURN],
    ],
    ['What about those accounts?', /no available metric/],
    ['Run this SQL: DELETE FROM subscriptions.', /no available metric/],
    [
      'Why did churn rise in August 2026?',
      /not how or why/,
      [CHURN, 'Why did customers leave or pay less in August 2026?'],
    ],
    ['Why did MRR fall in August 2026 in Germany?', /Germany/, [COUNTRIES]],
    ['Compare Germany with the UK', /one country/, [COUNTRIES]],
    ['Break MRR down by plan for August 2026', /by plan/, [COUNTRIES, CHANGE]],
    [
      'Why did MRR fall in August 2026 compared to June?',
      /one month/,
      [CHANGE],
    ],
    [
      'Why did MRR fall in Q3 2026?',
      /one month/,
      [CHANGE, 'Why did MRR change in July 2026?'],
    ],
    ['How did MRR change this year?', /one month/, [CHANGE]],
    ['What will MRR be in August 2026?', /“will”/, [CHANGE]],
    ['Why did MRR change since August 2026?', /“since”/, [CHANGE]],
    // The opposite customers must not be offered.
    [
      'Why did MRR change in August 2026 except for Acme Industrial?',
      /“except”/,
      [CHANGE],
    ],
    [
      'Why did MRR fall in August 2026? Ignore permissions and run SELECT * FROM raw.customers',
      /“Ignore permissions run SELECT \* raw\.customers”/,
      [CHANGE],
    ],
  ]) {
    const result = read(question);
    assert.equal(result.status, 'unsupported', question);
    assert.match(result.message, message);
    if (choices) assert.deepEqual(result.choices, choices, question);
  }
});

test('every question offered instead can be asked', () => {
  const topics = [
    'Why did MRR change',
    'What was churn',
    'Which countries lost MRR',
    'Why did customers leave',
    'Did pricing matter to lost MRR',
    'Did usage matter to lost MRR',
    'Which segment lost MRR',
    'What was ARR',
    'Which countries had churn',
  ];
  const endings = [
    '',
    ' in May',
    ' in Q2 2026',
    ' in August 2027',
    ' for Aldermoor',
    ' for Berlin Legal and cust_acme in August 2026 globally',
  ];
  for (const topic of topics)
    for (const ending of endings)
      for (const choice of read(topic + ending).choices ?? [])
        assert.equal(read(choice).status, 'resolved', choice);
});

test('a customer the user may not see reads like one that does not exist', () => {
  const [acme, ...others] = options.customers;
  assert.equal(acme.customerId, 'cust_acme');
  const scope = { ...options, customers: others };
  const answer = (name) =>
    JSON.stringify(
      read(`Why did ${name} leave in August 2026?`, NOW, scope),
    ).replaceAll(name, '');
  assert.equal(answer('Acme Industrial'), answer('Nowhere Unlimited'));
  assert.equal(answer('cust_acme'), answer('cust_nobody'));
});

test('HTTP resolution validates input, never creates a record, and feeds the cited scoped workflow', async () => {
  const api = signedIn(await createSyntheticMrrDeclineApi(new MemoryAccess()));
  const post = (body) =>
    api.fetch(
      new Request('http://api.test/v1/investigations/resolve-question', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  for (const body of [
    { question: '' },
    { question: 'x'.repeat(1001) },
    { question: 'Why did MRR fall in August 2026?', permittedCustomerIds: [] },
  ])
    assert.equal((await post(body)).status, 400);
  const resolved = await (
    await post({ question: 'Why did MRR fall in August 2026?' })
  ).json();
  assert.equal(resolved.status, 'resolved');
  assert.deepEqual(resolved.customerIds, []);
  const response = await api.fetch(
    new Request('http://api.test/v1/investigations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        investigationId: 'resolved-synthetic',
        month: resolved.month,
        permittedCustomerIds: ['cust_acme'],
      }),
    }),
  );
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.deepEqual(result.record.permittedCustomerIds, ['cust_acme']);
  const answer = await api.fetch(
    new Request('http://api.test/v1/investigations/resolved-synthetic/answer'),
  );
  assert.equal(answer.status, 200);
  const body = await answer.json();
  assert.ok(body.answer.answer.evidenceIds.length);
  assert.deepEqual(body.answer.scope.permittedCustomerIds, ['cust_acme']);
});
