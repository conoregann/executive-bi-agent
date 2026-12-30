import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { createMrrDeclineServer } from '../dist/index.js';
import { loadWebFiles } from '../dist/web-files.js';

const directory = await mkdtemp(join(tmpdir(), 'synthetic-web-'));
const logged = [];
let server;
let origin;
before(async () => {
  await mkdir(join(directory, 'web/assets'), { recursive: true });
  await writeFile(join(directory, 'secret.html'), 'synthetic secret');
  await writeFile(join(directory, 'web/index.html'), '<p>synthetic page</p>');
  await writeFile(join(directory, 'web/assets/app-1.js'), 'let synthetic;');
  await writeFile(join(directory, 'web/notes.env'), 'synthetic key');
  server = createMrrDeclineServer(
    { fetch: async () => Response.json({ status: 'api' }) },
    {
      webFiles: await loadWebFiles(join(directory, 'web')),
      httpsOnly: true,
      log: (entry) => logged.push(entry),
    },
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(directory, { recursive: true });
});

/** Sends a path as written; fetch would shorten `..` first. */
const raw = (path) =>
  new Promise((resolve, reject) => {
    get(`${origin}/`, { path, agent: false }, (response) => {
      let body = '';
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => resolve(body));
    }).on('error', reject);
  });

test('the page and its assets are served, compressed when asked', async () => {
  const page = await fetch(origin);
  assert.equal(await page.text(), '<p>synthetic page</p>');
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  assert.equal(page.headers.get('content-encoding'), 'gzip');
  const asset = await fetch(`${origin}/assets/app-1.js`, {
    headers: { 'accept-encoding': 'identity' },
  });
  assert.equal(await asset.text(), 'let synthetic;');
  assert.equal(asset.headers.get('content-encoding'), null);
  assert.match(asset.headers.get('content-type'), /^text\/javascript/u);
  assert.match(asset.headers.get('cache-control'), /immutable/u);
  const head = await fetch(origin, { method: 'HEAD' });
  assert.equal(await head.text(), '');
  assert.deepEqual([...new Set(logged.map(({ route }) => route))], ['web']);
});

test('nothing outside the built page can be read', async () => {
  for (const path of [
    '/../secret.html',
    '/assets/../../secret.html',
    '/%2e%2e/secret.html',
    '/..%2fsecret.html',
    '/notes.env',
    '/index.html',
    '/assets',
  ])
    assert.equal(await raw(path), '{"status":"api"}', path);
});

test('every response carries the security headers', async () => {
  for (const path of ['/', '/v1/investigations', '/health/live']) {
    const { headers } = await fetch(`${origin}${path}`);
    assert.match(
      headers.get('content-security-policy'),
      /^default-src 'none'.*frame-ancestors 'none'$/u,
    );
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('referrer-policy'), 'no-referrer');
    assert.equal(headers.get('strict-transport-security'), 'max-age=31536000');
  }
});

test('a missing build stops the start', async () => {
  await assert.rejects(
    loadWebFiles(join(directory, 'web/assets')),
    /has not been built/u,
  );
});
