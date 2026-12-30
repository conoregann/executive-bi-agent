import type { IncomingMessage } from 'node:http';
import { isIPv4, isIPv6 } from 'node:net';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** Allows so many attempts per key in a period, counted in this process only. */
export class AttemptLimit {
  // Windows are equally long, so insertion order is also expiry order.
  private readonly attempts = new Map<
    string,
    { count: number; endsAt: number }
  >();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /**
   * Counts an attempt before its work starts, so parallel ones cannot slip
   * past. Returns the seconds to wait when it must be refused.
   */
  begin(key: string): number | undefined {
    const now = Date.now();
    for (const [name, { endsAt }] of this.attempts) {
      if (endsAt > now) break;
      this.attempts.delete(name);
    }
    const current = this.attempts.get(key);
    if (!current)
      this.attempts.set(key, { count: 1, endsAt: now + this.windowMs });
    else if (current.count >= this.max)
      return Math.ceil((current.endsAt - now) / 1000);
    else current.count += 1;
    return undefined;
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}

/** Routes that calculate, store, or ask a model. */
const RUNS = [
  '/v1/investigations',
  '/v1/investigations/resolve-question',
  '/v1/investigations/:id/follow-ups',
];

/** What one address may ask of a public server, signed in or not. */
export class RequestLimits {
  private readonly requests = new AttemptLimit(300, MINUTE);
  private readonly signIns = new AttemptLimit(20, 15 * MINUTE);
  private readonly runs = new AttemptLimit(100, HOUR);

  /** The seconds to wait when the request must be refused. */
  begin(address: string, method: string, route: string): number | undefined {
    const wait = this.requests.begin(address);
    if (wait !== undefined || method !== 'POST') return wait;
    if (route === '/v1/sessions' || route === '/v1/demo')
      return this.signIns.begin(address);
    return RUNS.includes(route) ? this.runs.begin(address) : undefined;
  }
}

/**
 * What all demo visitors together may do in a day, whatever their addresses. It
 * bounds what they can store, and never holds back a user with an account.
 */
export class VisitorLimits {
  private readonly visits = new AttemptLimit(500, 24 * HOUR);
  private readonly runs = new AttemptLimit(3000, 24 * HOUR);

  beginVisit = () => this.visits.begin('everyone');
  beginRun = () => this.runs.begin('everyone');
}

/**
 * Who is asking. Proxies append the address they saw to X-Forwarded-For, so only
 * the entries of the host's own proxies, counted from the end, can be trusted.
 */
export function clientAddress(
  request: Pick<IncomingMessage, 'headers' | 'socket'>,
  proxyHops: number,
): string {
  const forwarded = String(request.headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((entry) => entry.trim());
  const named = proxyHops > 0 ? forwarded.at(-proxyHops) : undefined;
  const address =
    named && (isIPv4(named) || isIPv6(named))
      ? named
      : (request.socket.remoteAddress ?? 'unknown');
  const mapped = address.replace(/^::ffff:/iu, '');
  return isIPv6(mapped) ? networkOf(mapped) : mapped;
}

/** One IPv6 visitor usually holds a whole /64 network, so it counts as one. */
function networkOf(address: string): string {
  const [head = '', tail] = address.split('::');
  const start = head ? head.split(':') : [];
  const end = tail ? tail.split(':') : [];
  const zeros = Array<string>(Math.max(0, 8 - start.length - end.length));
  return [...start, ...(tail === undefined ? [] : zeros.fill('0')), ...end]
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':');
}
