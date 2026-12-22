import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createSubscriptionMonthRepository } from '@executive-bi/analytics';
import { TrustedMrrService } from '@executive-bi/metrics';
import { createOperationalRepository } from '@executive-bi/operations';
import { generateCompany } from '../../../data/synthetic/generate-company.mjs';
import {
  createMrrDeclineApi,
  loadSyntheticMrrDeclineDependencies,
} from '../dist/index.js';
import { MemoryAccess, signedIn } from './helpers/memory-access.mjs';

const { stories } = JSON.parse(
  await readFile(
    new URL(
      '../../../evals/investigations/company-stories.json',
      import.meta.url,
    ),
    'utf8',
  ),
);
const { company } = generateCompany();
const { documents } = await loadSyntheticMrrDeclineDependencies();
const metrics = new TrustedMrrService(
  createSubscriptionMonthRepository(company),
);
const api = signedIn(
  createMrrDeclineApi(
    { snapshot: company, documents },
    new MemoryAccess(),
    undefined,
    createOperationalRepository(company.operations),
  ),
);
async function send(path, body) {
  const response = await api.fetch(
    new Request(`http://api.test/v1/investigations${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
  return { status: response.status, body: await response.json() };
}

for (const story of stories) {
  const sources = [...story.supporting, ...story.conflicting];

  test(`story ${story.id}: every cited source exists`, () => {
    const known = new Set([
      ...company.operations.rows.map((row) => row.recordId),
      ...documents.map((document) => document.documentId),
    ]);
    assert.ok(sources.length > 0);
    assert.deepEqual(
      sources.filter((id) => !known.has(id)),
      [],
    );
  });

  if (story.explanation === 'not_answerable') {
    test(`story ${story.id}: no figure is given for the month or the next`, async () => {
      for (const month of [story.month, '2026-01-01']) {
        const comparison = await metrics.compareMrr({ month });
        assert.equal(comparison.status, 'data_unavailable');
        const started = await send('', {
          investigationId: `${story.id}-${month}`,
          month,
        });
        assert.equal(started.status, 422);
      }
    });
    continue;
  }

  test(`story ${story.id}: metrics match the written answer`, async () => {
    const comparison = await metrics.compareMrr({ month: story.month });
    assert.equal(
      comparison.value.previous.mrrEurCents,
      story.mrr.previousEurCents,
    );
    assert.equal(
      comparison.value.current.mrrEurCents,
      story.mrr.currentEurCents,
    );
    const movement = await metrics.getCustomerMrrMovement({
      month: story.month,
      limit: 100,
    });
    for (const expected of story.customers) {
      const row = movement.value.rows.find(
        (item) => item.customerId === expected.customerId,
      );
      assert.equal(row.mrrChangeEurCents, expected.changeEurCents);
      assert.equal(row.movement, expected.movement);
    }
  });

  const losses = story.customers.filter((item) => item.changeEurCents < 0);
  if (losses.length === 0) continue;
  test(`story ${story.id}: the investigation reaches its records`, async () => {
    const started = await send('', {
      investigationId: story.id,
      month: story.month,
    });
    assert.equal(started.status, 201);
    // The story's customers are the largest losses of the month.
    assert.deepEqual(
      started.body.record.driverCustomerIds.slice(0, losses.length).sort(),
      losses.map((item) => item.customerId).sort(),
    );
    const child = `${story.id}-context`;
    const context = await send(`/${story.id}/follow-ups`, {
      kind: 'mrr_cross_source',
      investigationId: child,
      question: 'Investigate revenue losses across sources',
    });
    assert.equal(context.status, 201);
    const { answer } = (await send(`/${child}/answer`)).body;
    const found = new Set(
      answer.evidence.flatMap(({ content }) => [
        content.documentId,
        ...(content.rows ?? []).map((row) => row.recordId),
      ]),
    );
    // Company-wide documents are not found by a customer search.
    const companyWide = documents
      .filter((document) => document.access.audience === 'company')
      .map((document) => document.documentId);
    assert.deepEqual(
      sources.filter((id) => !found.has(id) && !companyWide.includes(id)),
      [],
    );
  });
}

test('a first answer cites only documents from its two months', async () => {
  // Selmara cancelled in June and returned in August, with a review of each.
  await send('', { investigationId: 'dated', month: '2025-06-01' });
  const { answer } = (await send('/dated/answer')).body;
  assert.deepEqual(
    answer.evidence
      .filter((item) => item.type === 'document_chunk')
      .map((item) => item.sourceRef),
    ['selmara-cancellation-review:chunk:1'],
  );
});
