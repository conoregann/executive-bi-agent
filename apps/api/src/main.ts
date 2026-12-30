import { Pool } from 'pg';

import { createPostgresMrrDeclineApi } from './index.js';
import { createMrrDeclineServer } from './http-server.js';
import { PostgresInvestigationStore } from './persistence/postgres-investigation-store.js';
import { PostgresAccessStore, verifyPassword } from './access.js';
import { LOCAL_DEMO_USER, readConfig } from './config.js';
import { describeError, writeLog } from './log.js';
import { PostgresModelBudget } from './model-budget.js';
import { loadWebFiles } from './web-files.js';

const config = readConfig(process.env);
const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 5,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 30_000,
});
const analyticsPool = new Pool({
  connectionString: config.analyticsUrl,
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
const accessStore = new PostgresAccessStore(pool);
if (config.hosted) {
  const { rows } = await pool.query<{ role: string }>(
    'SELECT current_user AS role',
  );
  if (rows[0]?.role !== 'executive_bi_app')
    throw new Error(
      'DATABASE_URL must use the executive_bi_app role when hosted.',
    );
  const demo = await accessStore.credentials(LOCAL_DEMO_USER.username);
  if (
    demo &&
    (await verifyPassword(LOCAL_DEMO_USER.password, demo.passwordHash))
  )
    throw new Error('Remove the local demo user before hosting.');
}
if (config.demo) {
  const { rows } = await pool.query<{ allowed: boolean }>(
    "SELECT has_function_privilege('app.start_visit(text, timestamptz)', 'EXECUTE') AS allowed",
  );
  if (!rows[0]?.allowed)
    throw new Error('Run the database setup with BI_DEMO=true first.');
  const deleteOldVisits = () =>
    accessStore.deleteOldVisits().catch((error: unknown) =>
      writeLog({
        event: 'demo_reset_failed',
        error: describeError(error),
      }),
    );
  await deleteOldVisits();
  setInterval(() => void deleteOldVisits(), 60 * 60 * 1000).unref();
}
const identity = await analyticsPool.query<{ role: string }>(
  'SELECT current_user AS role',
);
if (identity.rows[0]?.role !== 'executive_bi_analytics')
  throw new Error(
    'Analytics connection must use the dedicated executive_bi_analytics role.',
  );
const webFiles = config.webDirectory
  ? await loadWebFiles(config.webDirectory)
  : undefined;
const server = createMrrDeclineServer(
  await createPostgresMrrDeclineApi(
    analyticsPool,
    new PostgresInvestigationStore(pool),
    accessStore,
    {
      demo: config.demo,
      ...(config.modelDailyCalls === undefined
        ? {}
        : { budget: new PostgresModelBudget(pool, config.modelDailyCalls) }),
    },
  ),
  {
    log: writeLog,
    httpsOnly: config.hosted,
    ...(webFiles ? { webFiles } : {}),
    ...(config.limitBehindProxies === undefined
      ? {}
      : { limitBehindProxies: config.limitBehindProxies }),
    readiness: {
      application: () => pool.query('SELECT 1 FROM app.investigations LIMIT 1'),
      analytics: () => analyticsPool.query('SELECT 1'),
    },
  },
);
// Only this computer may connect unless HOST says otherwise.
server.listen(config.port, config.host);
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
