import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readConfig } from '../dist/config.js';

const url = (password, query = '') =>
  `postgres://synthetic_user:${password}@db:5432/synthetic${query}`;
const own = {
  HOST: '0.0.0.0',
  DATABASE_URL: url('synthetic-own-1'),
  ANALYTICS_DATABASE_URL: url('synthetic-own-2'),
};

test('without settings, only this computer may connect', () => {
  const { host, port, hosted } = readConfig({
    DATABASE_URL: url('executive_bi_local_only'),
    ANALYTICS_DATABASE_URL: url('synthetic_analytics_local_only'),
  });
  assert.deepEqual([host, port, hosted], ['127.0.0.1', 3001, false]);
});

test('an address that others can reach counts as hosted', () => {
  assert.equal(readConfig(own).hosted, true);
  assert.equal(readConfig({ ...own, HOST: '::' }).hosted, true);
  assert.equal(readConfig({ ...own, BI_LOCAL_ONLY: 'true' }).hosted, false);
  assert.equal(readConfig({ ...own, BI_LOCAL_ONLY: 'yes' }).hosted, true);
});

test('a hosted app refuses published, missing, and hidden passwords', () => {
  for (const name of ['DATABASE_URL', 'ANALYTICS_DATABASE_URL'])
    for (const value of [
      url('executive_bi_local_only'),
      url('synthetic_app_local_only'),
      url('synthetic_analytics_local_only'),
      url('synthetic%5Fapp%5Flocal%5Fonly'),
      url('synthetic-own', '?password=synthetic_app_local_only'),
      url('synthetic-own', '?password=x&password=synthetic_app_local_only'),
      url(''),
    ])
      assert.throws(
        () => readConfig({ ...own, [name]: value }),
        new Error(`${name} needs its own password when hosted.`),
        value,
      );
});

test('a setting that cannot be read is refused without quoting it', () => {
  assert.throws(
    () => readConfig({ ...own, DATABASE_URL: 'synthetic-secret' }),
    new Error('DATABASE_URL must be a PostgreSQL URL.'),
  );
  for (const PORT of ['abc', '70000', '1.5'])
    assert.throws(() => readConfig({ ...own, PORT }), /PORT must be/u);
  assert.throws(() => readConfig({}), /DATABASE_URL is required/u);
});

test('a hosted app or a demo always limits requests and model calls', () => {
  const limits = (settings) => {
    const { demo, modelDailyCalls, limitBehindProxies } = readConfig({
      ...own,
      ...settings,
    });
    return [demo, modelDailyCalls, limitBehindProxies];
  };
  assert.deepEqual(limits({}), [false, 200, 0]);
  assert.deepEqual(limits({ BI_LOCAL_ONLY: 'true' }), [
    false,
    undefined,
    undefined,
  ]);
  assert.deepEqual(limits({ BI_LOCAL_ONLY: 'true', BI_DEMO: 'true' }), [
    true,
    200,
    0,
  ]);
  assert.deepEqual(limits({ MODEL_DAILY_CALLS: '0', PROXY_HOPS: '2' }), [
    false,
    0,
    2,
  ]);
  for (const name of ['MODEL_DAILY_CALLS', 'PROXY_HOPS'])
    for (const value of ['-1', '1.5', 'many'])
      assert.throws(
        () => limits({ [name]: value }),
        new Error(`${name} must be a whole number.`),
      );
});
