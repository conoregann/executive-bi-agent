/** Passwords published in this repository, so they protect nothing when hosted. */
const PUBLISHED_PASSWORDS = [
  'executive_bi_local_only',
  'synthetic_app_local_only',
  'synthetic_analytics_local_only',
];
/** The user that `docker compose up` creates on this computer. */
export const LOCAL_DEMO_USER = {
  username: 'guest',
  password: 'synthetic_demo_local_only',
};

const LOOPBACK = ['127.0.0.1', '::1', 'localhost'];

/**
 * Reads the settings, and stops the start when they are unsafe. Anything that other
 * computers may reach counts as hosted, unless BI_LOCAL_ONLY says that only this
 * computer can, as with a container whose port is published to it alone.
 */
export function readConfig(environment: Record<string, string | undefined>) {
  const databaseUrl = environment.DATABASE_URL;
  if (!databaseUrl)
    throw new Error('DATABASE_URL is required for persistent investigations.');
  const analyticsUrl = environment.ANALYTICS_DATABASE_URL;
  if (!analyticsUrl)
    throw new Error(
      'ANALYTICS_DATABASE_URL is required for read-only analytics.',
    );
  const port = Number(environment.PORT || '3001');
  if (!Number.isInteger(port) || port < 0 || port > 65_535)
    throw new Error('PORT must be a port number.');
  const host = environment.HOST || '127.0.0.1';
  const hosted =
    !LOOPBACK.includes(host) && environment.BI_LOCAL_ONLY !== 'true';
  if (hosted)
    for (const [name, url] of [
      ['DATABASE_URL', databaseUrl],
      ['ANALYTICS_DATABASE_URL', analyticsUrl],
    ] as const) {
      const password = passwordOf(name, url);
      if (!password || PUBLISHED_PASSWORDS.includes(password))
        throw new Error(`${name} needs its own password when hosted.`);
    }
  const demo = environment.BI_DEMO === 'true';
  const calls = wholeNumber(environment, 'MODEL_DAILY_CALLS');
  return {
    databaseUrl,
    analyticsUrl,
    host,
    port,
    hosted,
    webDirectory: environment.WEB_DIRECTORY || undefined,
    demo,
    /** A public model budget always has a limit. */
    modelDailyCalls: calls ?? (hosted || demo ? 200 : undefined),
    /** Undefined when no one but the operator can send requests. */
    limitBehindProxies:
      hosted || demo
        ? (wholeNumber(environment, 'PROXY_HOPS') ?? 0)
        : undefined,
  };
}

function wholeNumber(
  environment: Record<string, string | undefined>,
  name: string,
): number | undefined {
  const value = environment[name];
  if (!value) return undefined;
  if (!/^\d{1,6}$/u.test(value))
    throw new Error(`${name} must be a whole number.`);
  return Number(value);
}

/** The driver also takes a password from the query, which wins over the other. */
function passwordOf(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // The error would quote the password.
    throw new Error(`${name} must be a PostgreSQL URL.`);
  }
  return (
    url.searchParams.getAll('password').at(-1) ??
    decodeURIComponent(url.password)
  );
}
