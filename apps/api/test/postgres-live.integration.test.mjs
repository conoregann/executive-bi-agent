import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import { Pool } from 'pg';

import {
  createPostgresMrrDeclineApi,
  createSyntheticMrrDeclineApi,
} from '../dist/index.js';
import { PostgresInvestigationStore } from '../dist/postgres-store.js';
import { MemoryAccess, signedIn } from './helpers/memory-access.mjs';
import { generateCompany } from '../../../data/synthetic/generate-company.mjs';
import {
  createPostgresSubscriptionMonthRepository,
  createSubscriptionMonthRepository,
} from '../../../packages/analytics/dist/index.js';
import { provisionAdmin } from './helpers/postgres-access.mjs';

const hasDatabaseConnections = Boolean(
  process.env.DATABASE_URL && process.env.ANALYTICS_DATABASE_URL,
);
if (process.env.CI) {
  assert.ok(
    hasDatabaseConnections,
    'CI requires DATABASE_URL and ANALYTICS_DATABASE_URL for PostgreSQL integration tests',
  );
}

test(
  'PostgreSQL retains a scoped investigation and evidence across API instances',
  {
    skip: !hasDatabaseConnections,
  },
  async () => {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 5_000,
    });
    const analyticsPool = new Pool({
      connectionString: process.env.ANALYTICS_DATABASE_URL,
    });
    const investigationId = `test_${randomUUID().replaceAll('-', '')}`;
    const user = await provisionAdmin(pool);
    try {
      assert.equal(
        (await analyticsPool.query('SHOW default_transaction_read_only'))
          .rows[0].default_transaction_read_only,
        'on',
      );
      for (const sql of [
        'SELECT * FROM raw.source_snapshots',
        'SELECT * FROM app.investigations',
        'DELETE FROM analytics.subscription_month',
      ]) {
        await assert.rejects(analyticsPool.query(sql));
      }
      const first = user.signedIn(
        await createPostgresMrrDeclineApi(
          analyticsPool,
          new PostgresInvestigationStore(pool),
          user.access,
        ),
      );
      const response = await first.fetch(
        new Request('http://api.test/v1/investigations', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            investigationId,
            month: '2026-08-01',
            permittedCustomerIds: ['cust_acme'],
          }),
        }),
      );
      assert.equal(response.status, 201);
      const fixture = signedIn(
        await createSyntheticMrrDeclineApi(new MemoryAccess()),
      );
      const fixtureResponse = await fixture.fetch(
        new Request('http://api.test/v1/investigations', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            investigationId,
            month: '2026-08-01',
            permittedCustomerIds: ['cust_acme'],
          }),
        }),
      );
      assert.equal(fixtureResponse.status, 201);
      const fixtureAnswer = await fixture.fetch(
        new Request(
          `http://api.test/v1/investigations/${investigationId}/answer`,
        ),
      );
      const created = await response.json();
      const second = user.signedIn(
        await createPostgresMrrDeclineApi(
          analyticsPool,
          new PostgresInvestigationStore(pool),
          user.access,
        ),
      );
      const detail = await second.fetch(
        new Request(`http://api.test/v1/investigations/${investigationId}`),
      );
      assert.equal(detail.status, 200);
      assert.deepEqual((await detail.json()).record, created.record);
      const answerRequest = new Request(
        `http://api.test/v1/investigations/${investigationId}/answer`,
      );
      const originalAnswer = await first.fetch(answerRequest.clone());
      const retainedAnswer = await second.fetch(answerRequest);
      assert.equal(retainedAnswer.status, 200);
      const retainedBody = await retainedAnswer.json();
      assert.deepEqual(
        retainedBody.answer.chart.data,
        (await fixtureAnswer.json()).answer.chart.data,
      );
      assert.deepEqual(retainedBody, await originalAnswer.json());
      assert.deepEqual(retainedBody.answer.chart.permittedCustomerIds, [
        'cust_acme',
      ]);
      const chartEvidence = await second.fetch(
        new Request(
          `http://api.test/v1/investigations/${investigationId}/evidence/${retainedBody.answer.chart.sourceEvidenceId}`,
        ),
      );
      assert.equal(chartEvidence.status, 200);
      assert.deepEqual(
        retainedBody.answer.chart.data,
        (await chartEvidence.json()).evidence.content.rows,
      );
      const evidence = await second.fetch(
        new Request(
          `http://api.test/v1/investigations/${investigationId}/evidence/${created.record.evidenceIds[0]}`,
        ),
      );
      assert.equal(evidence.status, 200);
      const evidenceBody = await evidence.json();
      assert.equal(
        evidenceBody.evidence.evidenceId,
        created.record.evidenceIds[0],
      );
      assert.equal(evidenceBody.evidence.freshness, '2026-09-01T08:00:00Z');
    } finally {
      await user.remove([investigationId]);
      await analyticsPool.end();
      await pool.end();
    }
  },
);

test(
  'PostgreSQL retains linked country follow-ups and evidence across service restart',
  { skip: !hasDatabaseConnections },
  async () => {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 5000,
    });
    const analytics = new Pool({
      connectionString: process.env.ANALYTICS_DATABASE_URL,
      connectionTimeoutMillis: 5000,
    });
    const parentId = `synthetic_${randomUUID().replaceAll('-', '')}`;
    const childId = `synthetic_${randomUUID().replaceAll('-', '')}`;
    const request = (id, body) =>
      new Request(`http://api.test/v1/investigations${id && `/${id}`}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          'content-type': 'application/json',
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const user = await provisionAdmin(pool);
    try {
      const first = user.signedIn(
        await createPostgresMrrDeclineApi(
          analytics,
          new PostgresInvestigationStore(pool),
          user.access,
        ),
      );
      const created = await first.fetch(
        request('', {
          investigationId: parentId,
          month: '2026-08-01',
          permittedCustomerIds: ['cust_acme'],
        }),
      );
      assert.equal(created.status, 201);
      const parent = await created.json();
      const followResponse = await first.fetch(
        request(`${parentId}/follow-ups`, {
          kind: 'mrr_country_follow_up',
          investigationId: childId,
        }),
      );
      assert.equal(followResponse.status, 201);
      const original = await (
        await first.fetch(request(`${childId}/answer`))
      ).json();
      const second = user.signedIn(
        await createPostgresMrrDeclineApi(
          analytics,
          new PostgresInvestigationStore(pool),
          user.access,
        ),
      );
      const retained = await second.fetch(request(`${childId}/answer`));
      assert.equal(retained.status, 200);
      assert.deepEqual(await retained.json(), original);
      assert.equal(original.answer.comparison.mrrChangeEurCents, -240000);
      assert.deepEqual(original.answer.permittedCustomerIds, ['cust_acme']);
      for (const id of original.answer.sourceEvidenceIds)
        assert.equal(
          (await second.fetch(request(`${childId}/evidence/${id}`))).status,
          200,
        );
      assert.deepEqual(
        (await (await second.fetch(request(parentId))).json()).record,
        parent.record,
      );
    } finally {
      await user.remove([parentId, childId]);
      await analytics.end();
      await pool.end();
    }
  },
);

test(
  'synthetic PostgreSQL retains account drill-downs across restart without analytics access',
  { skip: !hasDatabaseConnections },
  async () => {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 5000,
    });
    const analytics = new Pool({
      connectionString: process.env.ANALYTICS_DATABASE_URL,
      connectionTimeoutMillis: 5000,
    });
    const parentId = `synthetic_${randomUUID().replaceAll('-', '')}`;
    const countryId = `synthetic_${randomUUID().replaceAll('-', '')}`;
    const childId = `synthetic_${randomUUID().replaceAll('-', '')}`;
    const request = (id, body) =>
      new Request(`http://api.test/v1/investigations${id && `/${id}`}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          'content-type': 'application/json',
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const user = await provisionAdmin(pool);
    try {
      const first = user.signedIn(
        await createPostgresMrrDeclineApi(
          analytics,
          new PostgresInvestigationStore(pool),
          user.access,
        ),
      );
      const created = await first.fetch(
        request('', {
          investigationId: parentId,
          month: '2026-08-01',
          permittedCustomerIds: ['cust_acme'],
        }),
      );
      assert.equal(created.status, 201);
      const parent = await created.json();
      const followResponse = await first.fetch(
        request(`${parentId}/follow-ups`, {
          kind: 'mrr_country_follow_up',
          investigationId: countryId,
        }),
      );
      assert.equal(followResponse.status, 201);
      const accounts = await first.fetch(
        request(`${countryId}/follow-ups`, {
          kind: 'mrr_customer_follow_up',
          investigationId: childId,
          country: 'DE',
        }),
      );
      assert.equal(accounts.status, 201);
      const original = await (
        await first.fetch(request(`${childId}/answer`))
      ).json();
      const second = user.signedIn(
        await createPostgresMrrDeclineApi(
          {
            query: async () => {
              throw new Error('analytics offline');
            },
          },
          new PostgresInvestigationStore(pool),
          user.access,
        ),
      );
      const retained = await second.fetch(request(`${childId}/answer`));
      assert.equal(retained.status, 200);
      assert.deepEqual(await retained.json(), original);
      assert.equal(original.answer.contributions.mrrChangeEurCents, -240000);
      assert.deepEqual(original.answer.permittedCustomerIds, ['cust_acme']);
      for (const id of original.answer.sourceEvidenceIds)
        assert.equal(
          (await second.fetch(request(`${childId}/evidence/${id}`))).status,
          200,
        );
      assert.deepEqual(
        (await (await second.fetch(request(parentId))).json()).record,
        parent.record,
      );
    } finally {
      await user.remove([parentId, countryId, childId]);
      await analytics.end();
      await pool.end();
    }
  },
);

test(
  'PostgreSQL cross-source evidence is readable after restart without analytics',
  { skip: !hasDatabaseConnections },
  async () => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const analytics = new Pool({
      connectionString: process.env.ANALYTICS_DATABASE_URL,
    });
    const id = `test_cross_${randomUUID().replaceAll('-', '')}`,
      childId = `${id}_child`;
    const request = (path, body) =>
      new Request(`http://api.test/v1/investigations${path && `/${path}`}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          'content-type': 'application/json',
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const user = await provisionAdmin(pool);
    try {
      const api = user.signedIn(
        await createPostgresMrrDeclineApi(
          analytics,
          new PostgresInvestigationStore(pool),
          user.access,
        ),
      );
      await (
        await api.fetch(
          request('', {
            investigationId: id,
            month: '2026-08-01',
            permittedCustomerIds: ['cust_acme'],
          }),
        )
      ).json();
      const created = await (
        await api.fetch(
          request(`${id}/follow-ups`, {
            kind: 'mrr_cross_source',
            investigationId: childId,
            question: 'Investigate revenue losses across sources',
          }),
        )
      ).json();
      assert.equal(created.status, 'completed');
      const original = await (
        await api.fetch(request(`${childId}/answer`))
      ).json();
      assert.equal(original.status, 'ok');
      assert.ok(
        original.answer.evidence
          .find((e) => e.evidenceId === 'ops_support')
          .content.rows.some((row) => row.category === 'escalation'),
      );
      await analytics.end();
      const restarted = user.signedIn(
        await createPostgresMrrDeclineApi(
          {
            async query() {
              throw Error('Analytics unavailable after restart');
            },
          },
          new PostgresInvestigationStore(pool),
          user.access,
        ),
      );
      assert.deepEqual(
        await (await restarted.fetch(request(`${childId}/answer`))).json(),
        original,
      );
    } finally {
      await user.remove([id, childId]);
      if (!analytics.ended) await analytics.end();
      await pool.end();
    }
  },
);

test(
  'PostgreSQL lists the same months, totals, and customers as the synthetic company',
  { skip: !hasDatabaseConnections },
  async () => {
    const pool = new Pool({
      connectionString: process.env.ANALYTICS_DATABASE_URL,
    });
    try {
      const postgres = createPostgresSubscriptionMonthRepository(pool);
      const memory = createSubscriptionMonthRepository(
        generateCompany().company,
      );
      const scope = ['cust_acme', 'cust_selmara'];
      assert.deepEqual(await postgres.months(), await memory.months());
      assert.deepEqual(await postgres.monthlyMrr(), await memory.monthlyMrr());
      assert.deepEqual(
        await postgres.monthlyMrr(scope),
        await memory.monthlyMrr(scope),
      );
      assert.deepEqual(await postgres.customers(), await memory.customers());
      assert.equal((await postgres.customers(scope)).length, 2);
    } finally {
      await pool.end();
    }
  },
);
