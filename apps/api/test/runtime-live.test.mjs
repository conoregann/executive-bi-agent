import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';

const databaseUrl = process.env.DATABASE_URL;
const analyticsUrl = process.env.ANALYTICS_DATABASE_URL;

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

test(
  'the API process survives lost database connections and stops on time',
  { skip: !databaseUrl || !analyticsUrl, timeout: 30_000 },
  async (t) => {
    const port = await freePort();
    const applicationName = `synthetic_runtime_${process.pid}`;
    const api = spawn(
      process.execPath,
      [fileURLToPath(new URL('../dist/main.js', import.meta.url))],
      {
        env: {
          ...process.env,
          PORT: String(port),
          PGAPPNAME: applicationName,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let stderr = '';
    api.stderr.on('data', (chunk) => (stderr += chunk));
    let stdout = '';
    api.stdout.on('data', (chunk) => (stdout += chunk));
    const exited = once(api, 'exit');
    const admin = new Pool({ connectionString: databaseUrl });
    t.after(async () => {
      api.kill('SIGKILL');
      await admin.end();
    });
    // Unknown credentials reach the database, so 401 proves a working pool.
    const login = async () => {
      const response = await fetch(`http://127.0.0.1:${port}/v1/sessions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'synthetic_nobody', password: 'x' }),
      });
      return response.status;
    };
    for (let attempt = 0; ; attempt += 1) {
      try {
        assert.equal(await login(), 401);
        break;
      } catch (error) {
        if (attempt === 50 || api.exitCode !== null)
          throw new Error(`API did not start: ${stderr}`, { cause: error });
        await delay(100);
      }
    }

    const external = Object.values(networkInterfaces())
      .flat()
      .find((address) => address.family === 'IPv4' && !address.internal);
    if (external)
      await assert.rejects(
        fetch(`http://${external.address}:${port}/health/live`, {
          signal: AbortSignal.timeout(2_000),
        }),
        'the API must listen only on this computer',
      );
    else t.diagnostic('No external network address; exposure not checked.');

    const terminated = await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1',
      [applicationName],
    );
    assert.equal(terminated.rowCount, 2, 'expected both idle pools');
    await delay(500);
    assert.equal(api.exitCode, null, `API stopped: ${stderr}`);
    assert.equal(await login(), 401);
    const ready = await fetch(`http://127.0.0.1:${port}/health/ready`);
    assert.equal(ready.status, 200, stdout);

    // A request that never finishes must not hold the process open.
    const stalled = connect(port, '127.0.0.1');
    stalled.on('error', () => {});
    await once(stalled, 'connect');
    stalled.write(
      'POST /v1/sessions HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{',
    );
    await delay(100);
    api.kill('SIGTERM');
    const result = await Promise.race([exited, delay(8_000, undefined)]);
    assert.deepEqual(result, [0, null], `API did not stop: ${stderr}`);

    const entries = stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.deepEqual(
      entries
        .filter((entry) => entry.event === 'connection_lost')
        .map((entry) => [entry.dependency, entry.error.code])
        .sort(),
      [
        ['analytics', '57P01'],
        ['application', '57P01'],
      ],
    );
    assert.ok(entries.some((entry) => entry.route === '/v1/sessions'));
    assert.ok(!stdout.includes('synthetic_nobody'));
  },
);

test(
  'a hosted app refuses to start as the database owner',
  { skip: !databaseUrl || !analyticsUrl, timeout: 30_000 },
  async (t) => {
    const admin = new Pool({ connectionString: databaseUrl });
    const owner = `synthetic_owner_${process.pid}`;
    await admin.query(
      `CREATE ROLE ${owner} SUPERUSER LOGIN PASSWORD 'synthetic-private'`,
    );
    t.after(async () => {
      await admin.query(`DROP ROLE ${owner}`);
      await admin.end();
    });
    const as = (value) => {
      const url = new URL(value);
      url.username = owner;
      url.password = 'synthetic-private';
      return url.href;
    };
    const api = spawn(
      process.execPath,
      [fileURLToPath(new URL('../dist/main.js', import.meta.url))],
      {
        env: {
          ...process.env,
          HOST: '0.0.0.0',
          PORT: '0',
          BI_LOCAL_ONLY: '',
          DATABASE_URL: as(databaseUrl),
          ANALYTICS_DATABASE_URL: as(analyticsUrl),
        },
        stdio: ['ignore', 'ignore', 'pipe'],
      },
    );
    let stderr = '';
    api.stderr.on('data', (chunk) => (stderr += chunk));
    const [code] = await once(api, 'exit');
    assert.equal(code, 1);
    assert.match(stderr, /must use the executive_bi_app role/u);
    assert.ok(!stderr.includes('synthetic-private'));
  },
);
