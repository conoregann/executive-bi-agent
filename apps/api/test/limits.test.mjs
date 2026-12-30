import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';

import { createMrrDeclineServer } from '../dist/index.js';
import { clientAddress, RequestLimits } from '../dist/limits.js';

const from = (remoteAddress, forwarded) => ({
  socket: { remoteAddress },
  headers: forwarded === undefined ? {} : { 'x-forwarded-for': forwarded },
});
/** How many of these requests are allowed before the first refusal. */
function allowed(limits, address, method, route, most = 5000) {
  for (let count = 0; count < most; count += 1)
    if (limits.begin(address(count), method, route) !== undefined) return count;
  return most;
}

test('an address is trusted only from the proxies of the host', () => {
  const spoofed = '9.9.9.9, 203.0.113.7';
  assert.equal(clientAddress(from('10.0.0.1', spoofed), 0), '10.0.0.1');
  assert.equal(clientAddress(from('10.0.0.1', spoofed), 1), '203.0.113.7');
  // Fewer entries than proxies, or no address, falls back to the connection.
  assert.equal(clientAddress(from('10.0.0.1', spoofed), 3), '10.0.0.1');
  assert.equal(clientAddress(from('10.0.0.1', 'unknown'), 1), '10.0.0.1');
  assert.equal(clientAddress(from('::ffff:10.0.0.1'), 0), '10.0.0.1');
});

test('one IPv6 network counts as one visitor', () => {
  const network = (address) => clientAddress(from(address), 0);
  assert.equal(network('2001:db8:1:2::1'), network('2001:db8:1:2:ff:0:0:9'));
  assert.equal(network('2001:DB8::1'), network('2001:0db8:0:0:1::'));
  assert.notEqual(network('2001:db8:1:2::1'), network('2001:db8:1:3::1'));
  assert.equal(network('::1'), '0:0:0:0');
});

test('each address has its own limits, which end', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const limits = new RequestLimits();
  const run = () => limits.begin('a', 'POST', '/v1/investigations');
  for (let count = 0; count < 100; count += 1) assert.equal(run(), undefined);
  assert.equal(run(), 3600);
  assert.equal(limits.begin('a', 'GET', '/v1/investigations'), undefined);
  assert.equal(limits.begin('b', 'POST', '/v1/investigations'), undefined);
  t.mock.timers.tick(3_600_000);
  assert.equal(run(), undefined);
});

test('sign-ins, visits, runs, and all requests are limited', () => {
  const one = () => 'a';
  const each = (count) => `address ${count}`;
  for (const [address, method, route, most] of [
    [one, 'GET', 'unmatched', 300],
    [one, 'POST', '/v1/sessions', 20],
    [one, 'POST', '/v1/demo', 20],
    [one, 'POST', '/v1/investigations/resolve-question', 100],
    [one, 'POST', '/v1/investigations/:id/follow-ups', 100],
    [each, 'POST', '/v1/demo', 500],
    [each, 'POST', '/v1/investigations', 3000],
    // Real users must still be able to sign in when a demo is flooded.
    [each, 'POST', '/v1/sessions', 5000],
  ])
    assert.equal(
      allowed(new RequestLimits(), address, method, route),
      most,
      route,
    );
});

test('the server refuses with 429 before the API runs, but not health checks', async (t) => {
  let calls = 0;
  const server = createMrrDeclineServer(
    {
      fetch: async () => {
        calls += 1;
        return Response.json({});
      },
    },
    { limitBehindProxies: 1 },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const send = (path, address, method = 'POST') =>
    fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: { 'x-forwarded-for': address },
    });
  for (let count = 0; count < 20; count += 1)
    assert.equal((await send('/v1/sessions', '203.0.113.1')).status, 200);
  const refused = await send('/v1/sessions', '203.0.113.1');
  assert.equal(refused.status, 429);
  assert.ok(Number(refused.headers.get('retry-after')) > 800);
  assert.equal((await refused.json()).status, 'too_many_requests');
  assert.equal(calls, 20);
  assert.equal((await send('/v1/sessions', '203.0.113.2')).status, 200);
  for (let count = 0; count < 300; count += 1)
    await send('/v1/sessions', '203.0.113.1');
  const health = await send('/health/live', '203.0.113.1', 'GET');
  assert.equal(health.status, 200);
});
