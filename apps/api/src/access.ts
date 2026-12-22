import {
  randomBytes,
  scrypt as scryptCallback,
  createHash,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import type { Pool } from 'pg';

const scrypt = promisify(scryptCallback);
export type UserAccess = {
  userId: string;
  role: 'admin' | 'restricted';
  customerIds: string[];
  active: boolean;
};
export interface AccessStore {
  credentials(
    username: string,
  ): Promise<{ userId: string; passwordHash: string } | undefined>;
  user(userId: string): Promise<UserAccess | undefined>;
  saveSession(hash: string, userId: string, expiresAt: Date): Promise<void>;
  sessionUser(hash: string): Promise<string | undefined>;
  deleteSession(hash: string): Promise<void>;
}
export const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const hash = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${hash.toString('hex')}`;
}
export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [salt, hex] = stored.split(':');
  if (
    !salt ||
    !hex ||
    !/^[0-9a-f]{32}$/u.test(salt) ||
    !/^[0-9a-f]{128}$/u.test(hex)
  )
    return false;
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  return timingSafeEqual(actual, Buffer.from(hex, 'hex'));
}
/** Checked for unknown usernames, so they take as long to refuse as known ones. */
export const UNKNOWN_USER_HASH = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

const MAX_SIGN_IN_ATTEMPTS = 10;
const SIGN_IN_WINDOW_MS = 15 * 60 * 1000;

/** Limits failed sign-ins per username, in this process only. */
export class SignInThrottle {
  // Windows are equally long, so insertion order is also expiry order.
  private readonly attempts = new Map<
    string,
    { count: number; endsAt: number }
  >();

  /**
   * Counts an attempt before its password is checked, so parallel guesses
   * cannot slip past. Returns the seconds to wait when it must be refused.
   */
  begin(username: string): number | undefined {
    const now = Date.now();
    for (const [name, { endsAt }] of this.attempts) {
      if (endsAt > now) break;
      this.attempts.delete(name);
    }
    const current = this.attempts.get(username);
    if (!current)
      this.attempts.set(username, {
        count: 1,
        endsAt: now + SIGN_IN_WINDOW_MS,
      });
    else if (current.count >= MAX_SIGN_IN_ATTEMPTS)
      return Math.ceil((current.endsAt - now) / 1000);
    else current.count += 1;
    return undefined;
  }

  succeed(username: string): void {
    this.attempts.delete(username);
  }
}
export class PostgresAccessStore implements AccessStore {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}
  async credentials(username: string) {
    const result = await this.pool.query<{
      user_id: string;
      password_hash: string;
    }>('SELECT user_id, password_hash FROM app.users WHERE username = $1', [
      username,
    ]);
    const row = result.rows[0];
    return row
      ? { userId: String(row.user_id), passwordHash: String(row.password_hash) }
      : undefined;
  }
  async user(userId: string): Promise<UserAccess | undefined> {
    const result = await this.pool.query<{
      user_id: string;
      role: UserAccess['role'];
      active: boolean;
      customer_ids: string[];
    }>(
      `SELECT u.user_id, u.role, u.active, COALESCE(array_agg(s.customer_id ORDER BY s.customer_id) FILTER (WHERE s.customer_id IS NOT NULL), '{}') AS customer_ids
      FROM app.users u LEFT JOIN app.user_customer_scopes s ON s.user_id = u.user_id
      WHERE u.user_id = $1 GROUP BY u.user_id`,
      [userId],
    );
    const row = result.rows[0];
    return row
      ? {
          userId: String(row.user_id),
          role: row.role,
          active: Boolean(row.active),
          customerIds: row.customer_ids,
        }
      : undefined;
  }
  /** Also removes every expired session, so they do not accumulate. */
  async saveSession(hash: string, userId: string, expiresAt: Date) {
    await this.pool.query(
      `WITH expired AS (DELETE FROM app.sessions WHERE expires_at <= now())
      INSERT INTO app.sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)`,
      [hash, userId, expiresAt],
    );
  }
  async sessionUser(hash: string): Promise<string | undefined> {
    const result = await this.pool.query<{ user_id: string }>(
      'SELECT user_id FROM app.sessions WHERE token_hash = $1 AND expires_at > now()',
      [hash],
    );
    return result.rows[0]?.user_id;
  }
  async deleteSession(hash: string) {
    await this.pool.query('DELETE FROM app.sessions WHERE token_hash = $1', [
      hash,
    ]);
  }
}
export function resolveScope(
  user: UserAccess,
  requested?: readonly string[],
): string[] | undefined {
  if (!user.active) return undefined;
  if (user.role === 'admin') return requested ? [...requested] : [];
  if (!user.customerIds.length) return undefined;
  if (requested?.some((id) => !user.customerIds.includes(id))) return undefined;
  return requested ? [...requested] : [...user.customerIds];
}
export function permitsRecord(
  user: UserAccess,
  customerIds: readonly string[],
): boolean {
  return (
    user.active &&
    (user.role === 'admin' ||
      (customerIds.length > 0 &&
        customerIds.every((id) => user.customerIds.includes(id))))
  );
}
