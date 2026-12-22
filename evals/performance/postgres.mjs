// Times first answers from the real API process on PostgreSQL, one user at a
// time and then 50 at once, and samples the process's memory. Signs in with
// synthetic users and removes everything it stored. No model is used.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cpus } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { hashPassword } from '../../apps/api/dist/access.js';
import pg from '../../apps/api/node_modules/pg/lib/index.js';

const { DATABASE_URL, ANALYTICS_DATABASE_URL, PATH } = process.env;
if (!DATABASE_URL || !ANALYTICS_DATABASE_URL)
  throw new Error('Set DATABASE_URL and ANALYTICS_DATABASE_URL.');

const users = 50;
const warmup = 50;
const runs = 500;
const loadMs = 15_000;
const port = 3999;
const base = `http://127.0.0.1:${port}`;
const prefix = `synthetic_perf_${randomUUID().slice(0, 8)}_`;
const password = randomBytes(24).toString('base64url');

const pool = new pg.Pool({ connectionString: DATABASE_URL });
// Only these variables, so a configured model cannot affect the result.
const api = spawn(
  process.execPath,
  [fileURLToPath(new URL('../../apps/api/dist/main.js', import.meta.url))],
  {
    env: { PATH, DATABASE_URL, ANALYTICS_DATABASE_URL, PORT: String(port) },
    stdio: ['ignore', 'ignore', 'inherit'],
  },
);

async function request(expected, path, options = {}) {
  const response = await fetch(base + path, {
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers },
  });
  const body = await response.json();
  if (response.status !== expected)
    throw new Error(`Expected ${expected}, received ${response.status}.`);
  return body;
}

async function signIn(user) {
  const { sessionToken } = await request(200, '/v1/sessions', {
    method: 'POST',
    body: JSON.stringify({ username: prefix + user, password }),
  });
  return sessionToken;
}

let sequence = 0;
async function firstAnswer(session) {
  const investigationId = `${prefix}${(sequence += 1)}`;
  const headers = { 'x-session-token': session };
  const startedAt = performance.now();
  const { accessToken } = await request(201, '/v1/investigations/mrr-decline', {
    method: 'POST',
    headers,
    body: JSON.stringify({ investigationId, month: '2026-08-01' }),
  });
  await request(200, `/v1/investigations/${investigationId}/answer`, {
    headers: { ...headers, authorization: `Bearer ${accessToken}` },
  });
  return performance.now() - startedAt;
}

function summarize(samples) {
  const sorted = samples.toSorted((left, right) => left - right);
  const percentile = (value) =>
    Number(sorted[Math.ceil(sorted.length * value) - 1]?.toFixed(1));
  return {
    answers: sorted.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
  };
}

const memoryMb = () =>
  Math.round(
    Number(execFileSync('ps', ['-o', 'rss=', '-p', String(api.pid)])) / 1024,
  );

try {
  for (let attempt = 0; ; attempt += 1) {
    if (api.exitCode !== null) throw new Error('The API did not start.');
    if ((await fetch(`${base}/health/ready`).catch(() => null))?.ok) break;
    if (attempt === 100) throw new Error('The API is not ready.');
    await delay(100);
  }
  const memory = { startedMb: memoryMb() };

  const passwordHash = await hashPassword(password);
  for (let user = 0; user < users; user += 1)
    await pool.query(
      "INSERT INTO app.users (user_id, username, password_hash, role) VALUES ($1, $1, $2, 'admin')",
      [prefix + user, passwordHash],
    );
  const signInStarted = performance.now();
  const sessions = await Promise.all(
    Array.from({ length: users }, (_, user) => signIn(user)),
  );
  const allSignedInMs = Math.round(performance.now() - signInStarted);

  for (let index = 0; index < warmup; index += 1)
    await firstAnswer(sessions[0]);
  const single = [];
  for (let index = 0; index < runs; index += 1)
    single.push(await firstAnswer(sessions[0]));
  memory.afterOneUserMb = memoryMb();

  // Each user asks again as soon as the previous answer arrives.
  const loaded = [];
  const failures = {};
  memory.peakMb = memory.afterOneUserMb;
  const sampler = setInterval(() => {
    memory.peakMb = Math.max(memory.peakMb, memoryMb());
  }, 500);
  const loadStarted = performance.now();
  await Promise.all(
    sessions.map(async (session) => {
      while (performance.now() - loadStarted < loadMs) {
        try {
          loaded.push(await firstAnswer(session));
        } catch (error) {
          failures[error.message] = (failures[error.message] ?? 0) + 1;
          await delay(100);
        }
      }
    }),
  );
  const elapsedSeconds = (performance.now() - loadStarted) / 1_000;
  clearInterval(sampler);
  await delay(5_000);
  memory.fiveSecondsAfterLoadMb = memoryMb();

  const { rows } = await pool.query(
    "SELECT current_setting('server_version') AS version, (SELECT count(DISTINCT customer_id)::int FROM analytics.subscription_month) AS customers",
  );
  console.log(
    JSON.stringify(
      {
        label: 'synthetic',
        processor: cpus()[0]?.model,
        node: process.version,
        postgres: rows[0].version,
        customers: rows[0].customers,
        oneUser: summarize(single),
        load: {
          users,
          ...summarize(loaded),
          answersPerSecond: Math.round(loaded.length / elapsedSeconds),
          failures,
          allSignedInMs,
        },
        memory,
      },
      null,
      2,
    ),
  );
  if (Object.keys(failures).length > 0) process.exitCode = 1;
} finally {
  if (api.exitCode === null) {
    api.kill('SIGTERM');
    await once(api, 'exit');
  }
  for (const [table, column] of [
    ['investigation_owners', 'investigation_id'],
    ['investigations', 'investigation_id'],
    ['users', 'user_id'],
  ])
    await pool.query(
      `DELETE FROM app.${table} WHERE starts_with(${column}, $1)`,
      [prefix],
    );
  await pool.end();
}
