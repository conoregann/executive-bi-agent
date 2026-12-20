import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { after, before, test } from 'node:test';

import { createMrrDeclineServer } from '../dist/index.js';

let server;
before(async () => {
  server = createMrrDeclineServer({
    fetch: async () => Response.json({ status: 'ok' }),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});
after(() => new Promise((resolve) => server.close(resolve)));

/** Raw sockets send request targets that fetch would normalize or refuse. */
function statusFor(head) {
  return new Promise((resolve, reject) => {
    const socket = connect(server.address().port, '127.0.0.1', () =>
      socket.write(`${head}\r\nConnection: close\r\n\r\n`),
    );
    let response = '';
    socket.setTimeout(2_000, () => socket.destroy(new Error('No response.')));
    socket.on('data', (chunk) => (response += chunk));
    socket.on('error', reject);
    socket.on('close', () => resolve(Number(response.split(' ')[1])));
  });
}

for (const [name, head] of [
  ['an unparseable target', 'GET // HTTP/1.1\r\nHost: localhost'],
  ['an unparseable host', 'GET / HTTP/1.1\r\nHost: a b'],
  ['credentials in the target', 'GET http://a:b@c/ HTTP/1.1\r\nHost: c'],
  ['an unsupported method', 'TRACE / HTTP/1.1\r\nHost: localhost'],
]) {
  test(`${name} returns 400 and the server keeps serving`, async () => {
    assert.equal(await statusFor(head), 400);
    assert.equal(await statusFor('GET / HTTP/1.1\r\nHost: localhost'), 200);
  });
}
