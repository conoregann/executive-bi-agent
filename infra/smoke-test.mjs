// Checks a running copy of the app from outside, as a visitor would use it: the page,
// its headers, sign-in, one investigation, and a citation. Synthetic data only.
// Usage: node infra/smoke-test.mjs [url] [username] [password], or with the username
// "visitor" and no password for a demo that lets visitors in.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const [
  origin = 'http://127.0.0.1:3000',
  username = 'guest',
  password = 'synthetic_demo_local_only',
] = process.argv.slice(2);

const page = await fetch(origin);
assert.equal(page.status, 200);
assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
const html = await page.text();
for (const [, path] of html.matchAll(/(?:src|href)="(\/[^"]+)"/gu))
  assert.equal((await fetch(new URL(path, origin))).status, 200, path);

let sessionToken;
async function call(path, { method, body, status = 200 } = {}) {
  const response = await fetch(new URL(`/v1/${path}`, origin), {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: {
      'content-type': 'application/json',
      ...(sessionToken ? { 'x-session-token': sessionToken } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.equal(response.status, status, path);
  return status === 204 ? undefined : response.json();
}
await call('investigations', { status: 401 });
({ sessionToken } =
  username === 'visitor'
    ? await call('demo', { body: {} })
    : await call('sessions', { body: { username, password } }));

const { month, customerIds } = await call('investigations/resolve-question', {
  body: { question: 'Why did MRR fall in August 2026?' },
});
assert.deepEqual([month, customerIds], ['2026-08-01', []]);
const investigationId = `synthetic_smoke_${randomUUID()}`;
await call('investigations', {
  body: { investigationId, month },
  status: 201,
});
const { answer } = await call(`investigations/${investigationId}/answer`);
assert.equal(answer.drivers[0].customerId, 'cust_acme');
const [cited] = answer.evidence;
const { evidence } = await call(
  `investigations/${investigationId}/evidence/${cited.evidenceId}`,
);
assert.equal(evidence.evidenceId, cited.evidenceId);
await call('sessions', { method: 'DELETE', status: 204 });
await call('investigations', { status: 401 });
console.log(`Smoke test passed: ${origin}`);
