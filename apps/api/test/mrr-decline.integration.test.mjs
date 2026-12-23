import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

import {
  createMrrDeclineServer,
  createMrrDeclineApi,
  createSyntheticMrrDeclineApi,
  loadSyntheticMrrDeclineDependencies,
} from '../dist/index.js';
import { MemoryAccess, signedIn } from './helpers/memory-access.mjs';

const endpoint = 'http://api.test/v1/investigations';

test('synthetic partial month blocks the API and retains source coverage evidence', async () => {
  const dependencies = await loadSyntheticMrrDeclineDependencies();
  const snapshot = structuredClone(dependencies.snapshot);
  snapshot.coverage.find((item) => item.month === '2026-08-01').status =
    'incomplete';
  const api = signedIn(
    createMrrDeclineApi({ ...dependencies, snapshot }, new MemoryAccess()),
  );
  const response = await api.fetch(
    request({ investigationId: 'partial-august', month: '2026-08-01' }),
  );
  const body = await response.json();
  assert.equal(response.status, 422);
  assert.equal(body.status, 'blocked');
  assert.ok(body.warnings.includes('source_incomplete'));
  const evidenceResponse = await api.fetch(
    new Request(
      `http://api.test/v1/investigations/partial-august/evidence/${body.record.evidenceIds[0]}`,
    ),
  );
  assert.equal(evidenceResponse.status, 200);
  const detail = await evidenceResponse.json();
  assert.equal(detail.evidence.content.sourceStatus, 'incomplete');
  assert.equal(detail.evidence.content.absenceConfirmed, false);
});

function request(body, options = {}) {
  return new Request(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...options.headers },
    body: JSON.stringify(body),
  });
}

test('loads only labeled synthetic fixtures and completes the scoped MRR-decline endpoint', async () => {
  const dependencies = await loadSyntheticMrrDeclineDependencies();
  assert.equal(dependencies.snapshot.rows.length, 16);
  assert.deepEqual(
    dependencies.documents.map((document) => document.documentId),
    [
      'payment-incident-281',
      'august-sales-review',
      'selmara-cancellation-review',
      'selmara-return-review',
      'october-pricing-review',
      'december-billing-note',
      'march-outage-review',
    ],
  );
  assert.deepEqual(dependencies.documents[1]?.customerIds, ['cust_acme']);

  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/investigations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        investigationId: 'august-decline',
        month: '2026-08-01',
        permittedCustomerIds: ['cust_acme', 'cust_riviera'],
      }),
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.status, 'completed');
    assert.deepEqual(body.record.permittedCustomerIds, [
      'cust_acme',
      'cust_riviera',
    ]);
    assert.deepEqual(body.record.driverCustomerIds, [
      'cust_acme',
      'cust_riviera',
    ]);
    assert.equal(body.record.plan.maximumToolCalls, 6);
    assert.ok(body.record.evidenceIds.length >= 5);
    assert.equal('accessToken' in body, false);
    const evidenceId = body.record.evidenceIds[0];
    const detail = await fetch(`${baseUrl}/v1/investigations/august-decline`);
    assert.equal(detail.status, 200);
    assert.deepEqual((await detail.json()).record, body.record);
    const evidence = await fetch(
      `${baseUrl}/v1/investigations/august-decline/evidence/${evidenceId}`,
    );
    assert.equal(evidence.status, 200);
    const evidenceBody = await evidence.json();
    assert.equal(evidenceBody.evidence.evidenceId, evidenceId);
    assert.ok(evidenceBody.evidence.source);
    assert.ok(evidenceBody.evidence.freshness);
    // A follow-up keeps the period and customers, and cannot change either.
    for (const change of [
      { month: '2026-07-01' },
      { permittedCustomerIds: ['cust_acme', 'cust_riviera'] },
    ]) {
      const changed = await fetch(
        `${baseUrl}/v1/investigations/august-decline/follow-ups`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            kind: 'customer_churn_follow_up',
            investigationId: 'changed-scope',
            ...change,
          }),
        },
      );
      assert.equal(changed.status, 400);
      assert.equal((await changed.json()).status, 'invalid_request');
    }
    const missing = await fetch(`${baseUrl}/v1/investigations/changed-scope`);
    assert.equal(missing.status, 404);
  });
});

test('rejects malformed input before it can reach the investigation service', async () => {
  const api = signedIn(await createSyntheticMrrDeclineApi(new MemoryAccess()));
  const response = await api.fetch(
    request({
      investigationId: 'invalid',
      month: '2026-08',
      extra: 'do not forward',
    }),
  );

  assert.equal(response.status, 400);
  assert.equal((await response.json()).status, 'invalid_request');

  const accepted = await api.fetch(
    request({ investigationId: 'invalid', month: '2026-08-01' }),
  );
  assert.equal(accepted.status, 201);
});

test('returns a contract-valid conflict for a reused investigation ID', async () => {
  const api = signedIn(await createSyntheticMrrDeclineApi(new MemoryAccess()));
  const first = await api.fetch(
    request({ investigationId: 'same-id', month: '2026-08-01' }),
  );
  const duplicate = await api.fetch(
    request({ investigationId: 'same-id', month: '2026-08-01' }),
  );

  assert.equal(first.status, 201);
  assert.equal(duplicate.status, 409);
  const body = await duplicate.json();
  assert.equal(body.status, 'conflict');
  assert.match(body.error, /already been used/);
});

async function withServer(run) {
  const server = createMrrDeclineServer(
    signedIn(await createSyntheticMrrDeclineApi(new MemoryAccess())),
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, 'close');
  }
}
