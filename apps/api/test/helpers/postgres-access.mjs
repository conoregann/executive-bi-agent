import { randomUUID } from 'node:crypto';
import { PostgresAccessStore, newToken, tokenHash } from '../../dist/access.js';
import { signedIn } from './memory-access.mjs';

/** Saves a signed-in synthetic admin. `remove` deletes it and what it stored. */
export async function provisionAdmin(pool) {
  const access = new PostgresAccessStore(pool);
  const userId = `synthetic_admin_${randomUUID().replaceAll('-', '')}`;
  const session = newToken();
  await pool.query(
    "INSERT INTO app.users (user_id, username, password_hash, role) VALUES ($1, $1, 'synthetic', 'admin')",
    [userId],
  );
  await access.saveSession(
    tokenHash(session),
    userId,
    new Date(Date.now() + 600_000),
  );
  return {
    access,
    signedIn: (api) => signedIn(api, session),
    async remove(investigationIds) {
      await pool.query(
        'DELETE FROM app.investigation_owners WHERE investigation_id = ANY($1::text[])',
        [investigationIds],
      );
      await pool.query(
        'DELETE FROM app.investigations WHERE investigation_id = ANY($1::text[])',
        [investigationIds],
      );
      await pool.query('DELETE FROM app.users WHERE user_id = $1', [userId]);
    },
  };
}
