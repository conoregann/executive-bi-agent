import { Pool } from 'pg';

import { createPostgresMrrDeclineApi } from './index.js';
import { createMrrDeclineServer } from './http-server.js';
import { PostgresInvestigationStore } from './persistence/postgres-investigation-store.js';
import { PostgresAccessStore } from './access.js';
import { describeError, writeLog } from './log.js';

const port = Number.parseInt(process.env.PORT ?? '3001', 10);
const connectionString = process.env.DATABASE_URL;
if (!connectionString)
  throw new Error('DATABASE_URL is required for persistent investigations.');
const pool = new Pool({
  connectionString,
  max: 5,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 30_000,
});
const analyticsConnectionString = process.env.ANALYTICS_DATABASE_URL;
if (!analyticsConnectionString)
  throw new Error(
    'ANALYTICS_DATABASE_URL is required for read-only analytics.',
  );
const analyticsPool = new Pool({
  connectionString: analyticsConnectionString,
  max: 5,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 30_000,
  statement_timeout: 5_000,
});
// Without a listener, losing an idle connection stops the process. The pool
// discards that connection and opens another for the next query.
for (const [name, target] of [
  ['application', pool],
  ['analytics', analyticsPool],
] as const) {
  target.on('error', (error) =>
    writeLog({
      event: 'connection_lost',
      dependency: name,
      error: describeError(error),
    }),
  );
}
await pool.query('SELECT 1 FROM app.investigations LIMIT 1');
const identity = await analyticsPool.query<{ role: string }>(
  'SELECT current_user AS role',
);
if (identity.rows[0]?.role !== 'executive_bi_analytics')
  throw new Error(
    'Analytics connection must use the dedicated executive_bi_analytics role.',
  );
const server = createMrrDeclineServer(
  await createPostgresMrrDeclineApi(
    analyticsPool,
    new PostgresInvestigationStore(pool),
    new PostgresAccessStore(pool),
  ),
  {
    log: writeLog,
    readiness: {
      application: () => pool.query('SELECT 1 FROM app.investigations LIMIT 1'),
      analytics: () => analyticsPool.query('SELECT 1'),
    },
  },
);
// Only this computer may connect until hosting adds HTTPS and request limits.
server.listen(port, '127.0.0.1');
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    server.close(() => {
      void pool.end();
      void analyticsPool.end();
    });
    // Unfinished requests get five seconds before their connections close.
    setTimeout(() => server.closeAllConnections(), 5_000).unref();
  });
}
