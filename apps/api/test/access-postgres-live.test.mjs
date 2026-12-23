import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import {
  PostgresAccessStore,
  hashPassword,
  tokenHash,
} from '../dist/access.js';
import { PostgresInvestigationStore } from '../dist/postgres-store.js';

test(
  'PostgreSQL sessions, grants, ownership and revocation use current rows',
  { skip: !process.env.DATABASE_URL },
  async () => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const client = await pool.connect();
    const access = new PostgresAccessStore(client);
    const id = `synthetic_access_${randomUUID().replaceAll('-', '')}`;
    try {
      await client.query('BEGIN');
      await client.query(
        'INSERT INTO app.users (user_id, username, password_hash, role) VALUES ($1,$2,$3,$4)',
        [id, id, await hashPassword('synthetic-password'), 'restricted'],
      );
      await client.query(
        'INSERT INTO app.user_customer_scopes (user_id, customer_id) VALUES ($1,$2)',
        [id, 'cust_acme'],
      );
      assert.equal((await access.credentials(id)).userId, id);
      assert.deepEqual((await access.user(id)).customerIds, ['cust_acme']);
      const hash = tokenHash('synthetic-session');
      await access.saveSession(hash, id, new Date(Date.now() + 60_000));
      assert.equal(await access.sessionUser(hash), id);
      // An expired session is refused, and the next sign-in removes it.
      const expired = tokenHash('synthetic-expired-session');
      const saved = async () =>
        (
          await client.query(
            'SELECT token_hash FROM app.sessions WHERE user_id = $1',
            [id],
          )
        ).rows.map((row) => row.token_hash);
      await access.saveSession(expired, id, new Date(Date.now() - 1000));
      assert.equal((await saved()).length, 2);
      assert.equal(await access.sessionUser(expired), undefined);
      const next = tokenHash('synthetic-next-session');
      await access.saveSession(next, id, new Date(Date.now() + 60_000));
      assert.deepEqual((await saved()).sort(), [hash, next].sort());
      await access.deleteSession(hash);
      assert.equal(await access.sessionUser(hash), undefined);
      assert.equal(await access.sessionUser(next), id);
      const store = new PostgresInvestigationStore(client);
      const reserve = (investigationId, ownerId) =>
        store.reserve({ investigationId }, ownerId);
      assert.equal(await reserve(id, id), true);
      assert.equal((await store.get(id)).ownerId, id);
      assert.equal(await reserve(id, id), false);
      // History, follow-ups, and sharing read the same rows.
      const steps = [
        'compare_mrr',
        'get_mrr_movement',
        'get_customer_mrr_movement',
        'breakdown_mrr_by_plan',
        'search_company_knowledge',
      ];
      const comparison = [
        'breakdown_mrr_by_country_previous',
        'breakdown_mrr_by_country_current',
      ];
      const record = (investigationId, fields) => ({
        investigationId,
        month: '2026-08-01',
        permittedCustomerIds: ['cust_acme'],
        status: 'completed',
        evidenceIds: [],
        warnings: [],
        ...fields,
      });
      await store.finalize(
        id,
        record(id, {
          kind: 'mrr_decline',
          plan: { investigationId: id, steps, maximumToolCalls: 5 },
          driverCustomerIds: [],
        }),
        [],
      );
      const child = `${id}_child`;
      await reserve(child, id);
      await store.finalize(
        child,
        record(child, {
          kind: 'mrr_country_follow_up',
          parentInvestigationId: id,
          plan: {
            investigationId: child,
            steps: comparison,
            maximumToolCalls: 2,
          },
        }),
        [],
      );
      const listed = await store.list(id, 10);
      assert.deepEqual(
        listed.map((item) => item.record.investigationId),
        [id],
      );
      assert.ok(Date.parse(listed[0].createdAt) > 0);
      assert.deepEqual(await store.list('unknown_user', 10), []);
      assert.deepEqual(
        (await store.followUps(id)).map((item) => item.investigationId),
        [child],
      );
      assert.equal((await store.get(id)).shared, false);
      assert.equal(await store.setShared(id, 'unknown_user', true), false);
      assert.equal(await store.setShared(id, id, true), true);
      assert.equal((await store.get(id)).shared, true);
      assert.equal(await store.setShared(id, id, false), true);
      assert.equal((await store.get(id)).shared, false);
      // Saved before owners existed.
      await client.query(
        "INSERT INTO app.investigations (investigation_id, plan) VALUES ($1, '{}')",
        [`${id}_unowned`],
      );
      assert.equal(await store.get(`${id}_unowned`), undefined);
      // Without its owner, the investigation is not saved either.
      await client.query('SAVEPOINT unknown_owner');
      await assert.rejects(reserve(`${id}_orphan`, 'unknown_user'), {
        code: '23503',
      });
      await client.query('ROLLBACK TO SAVEPOINT unknown_owner');
      assert.equal(await store.get(`${id}_orphan`), undefined);
      await client.query(
        'DELETE FROM app.user_customer_scopes WHERE user_id = $1',
        [id],
      );
      assert.deepEqual((await access.user(id)).customerIds, []);
      await client.query(
        'UPDATE app.users SET active = false WHERE user_id = $1',
        [id],
      );
      assert.equal((await access.user(id)).active, false);
      await client.query('ROLLBACK');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
      await pool.end();
    }
  },
);
