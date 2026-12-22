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
      const store = new PostgresInvestigationStore(client);
      const reserve = (investigationId, ownerId) =>
        store.reserve({ investigationId }, 'a'.repeat(64), ownerId);
      assert.equal(await reserve(id, id), true);
      assert.equal((await store.get(id)).ownerId, id);
      assert.equal(await reserve(id, id), false);
      // Saved before owners existed.
      await client.query(
        "INSERT INTO app.investigations (investigation_id, plan, access_token_hash) VALUES ($1, '{}', $2)",
        [`${id}_unowned`, 'a'.repeat(64)],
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
