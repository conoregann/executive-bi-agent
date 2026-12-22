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

const endpoint = 'http://api.test/v1/investigations/mrr-decline';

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
      { headers: { authorization: `Bearer ${body.accessToken}` } },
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
    ['payment-incident-281', 'august-sales-review'],
  );
  assert.deepEqual(dependencies.documents[1]?.customerIds, ['cust_acme']);

  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/investigations/mrr-decline`, {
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
    assert.equal(body.record.plan.maximumToolCalls, 5);
    assert.ok(body.record.evidenceIds.length >= 5);
    assert.match(body.accessToken, /^[A-Za-z0-9_-]{43}$/u);
    const evidenceId = body.record.evidenceIds[0];
    const detail = await fetch(`${baseUrl}/v1/investigations/august-decline`, {
      headers: { authorization: `Bearer ${body.accessToken}` },
    });
    assert.equal(detail.status, 200);
    assert.deepEqual((await detail.json()).record, body.record);
    const evidence = await fetch(
      `${baseUrl}/v1/investigations/august-decline/evidence/${evidenceId}`,
      { headers: { authorization: `Bearer ${body.accessToken}` } },
    );
    assert.equal(evidence.status, 200);
    const evidenceBody = await evidence.json();
    assert.equal(evidenceBody.evidence.evidenceId, evidenceId);
    assert.ok(evidenceBody.evidence.source);
    assert.ok(evidenceBody.evidence.freshness);
    assert.equal(
      (
        await fetch(`${baseUrl}/v1/investigations/august-decline`, {
          headers: { authorization: `Bearer ${'x'.repeat(43)}` },
        })
      ).status,
      404,
    );
    const followUp = await fetch(
      `${baseUrl}/v1/investigations/august-decline/follow-up-context`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${body.accessToken}`,
        },
        body: JSON.stringify({
          month: '2026-08-01',
          permittedCustomerIds: ['cust_acme', 'cust_riviera'],
        }),
      },
    );
    assert.equal(followUp.status, 200);
    assert.deepEqual((await followUp.json()).record, body.record);
    const broader = await fetch(
      `${baseUrl}/v1/investigations/august-decline/follow-up-context`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${body.accessToken}`,
        },
        body: JSON.stringify({ month: '2026-08-01' }),
      },
    );
    assert.equal(broader.status, 403);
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
  assert.equal(body.status, 'invalid_request');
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
