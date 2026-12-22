// Times a first answer over HTTP with in-memory synthetic fixtures: start an
// investigation, then read its answer, both with a signed-in session. Excludes
// PostgreSQL, password checks, and models.
import { once } from 'node:events';
import { cpus } from 'node:os';

import {
  createMrrDeclineApi,
  createMrrDeclineServer,
  loadSyntheticMrrDeclineDependencies,
} from '../../apps/api/dist/index.js';
import {
  MemoryAccess,
  signedIn,
} from '../../apps/api/test/helpers/memory-access.mjs';

const warmup = 100;
const runs = 1_000;
const server = createMrrDeclineServer(
  signedIn(
    createMrrDeclineApi(
      await loadSyntheticMrrDeclineDependencies(),
      new MemoryAccess(),
    ),
  ),
);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}/v1/investigations`;

async function read(expected, ...request) {
  const response = await fetch(...request);
  const body = await response.json();
  if (response.status !== expected)
    throw new Error(`Expected ${expected}, received ${response.status}.`);
  return body;
}

const samples = [];
for (let index = 0; index < warmup + runs; index += 1) {
  const investigationId = `synthetic_performance_${index}`;
  const startedAt = performance.now();
  const { accessToken } = await read(201, `${base}/mrr-decline`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ investigationId, month: '2026-08-01' }),
  });
  await read(200, `${base}/${investigationId}/answer`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (index >= warmup) samples.push(performance.now() - startedAt);
}
server.close();

samples.sort((left, right) => left - right);
const percentile = (value) =>
  Number(samples[Math.ceil(runs * value) - 1].toFixed(2));
console.log(
  JSON.stringify(
    {
      label: 'synthetic',
      runs,
      processor: cpus()[0]?.model,
      node: process.version,
      p50Ms: percentile(0.5),
      p95Ms: percentile(0.95),
      p99Ms: percentile(0.99),
    },
    null,
    2,
  ),
);
