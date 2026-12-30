import { tokenHash } from '../../dist/access.js';

export const ADMIN_SESSION = 'synthetic_admin_session'.padEnd(43, '_');
export const COLLEAGUE_SESSION = 'synthetic_colleague_session'.padEnd(43, '_');

/** Sends each request with a session, by default the synthetic admin's. */
export function signedIn(api, session = ADMIN_SESSION) {
  return {
    fetch(request) {
      const headers = new Headers(request.headers);
      headers.set('x-session-token', session);
      return api.fetch(new Request(request, { headers }));
    },
  };
}

/**
 * Synthetic users: alice sees Acme and bob sees Riviera. synthetic_admin and
 * synthetic_colleague see all customers and are already signed in.
 */
export class MemoryAccess {
  constructor(passwordHash) {
    this.users = new Map([
      ...['synthetic_admin', 'synthetic_colleague'].map((userId) => [
        userId,
        { userId, role: 'admin', active: true, customerIds: [] },
      ]),
      [
        'alice',
        {
          userId: 'alice',
          role: 'restricted',
          active: true,
          customerIds: ['cust_acme'],
        },
      ],
      [
        'bob',
        {
          userId: 'bob',
          role: 'restricted',
          active: true,
          customerIds: ['cust_riviera'],
        },
      ],
    ]);
    this.passwordHash = passwordHash;
    this.sessions = new Map([
      [tokenHash(ADMIN_SESSION), 'synthetic_admin'],
      [tokenHash(COLLEAGUE_SESSION), 'synthetic_colleague'],
    ]);
  }
  async credentials(name) {
    return this.users.has(name)
      ? { userId: name, passwordHash: this.passwordHash }
      : undefined;
  }
  async user(id) {
    return this.users.get(id);
  }
  async saveSession(hash, id) {
    this.sessions.set(hash, id);
  }
  async sessionUser(hash) {
    return this.sessions.get(hash);
  }
  async deleteSession(hash) {
    this.sessions.delete(hash);
  }
  async startVisit(hash) {
    const userId = `visitor_${this.users.size}`;
    this.users.set(userId, {
      userId,
      role: 'admin',
      active: true,
      visitor: true,
      customerIds: [],
    });
    this.sessions.set(hash, userId);
    return userId;
  }
}
