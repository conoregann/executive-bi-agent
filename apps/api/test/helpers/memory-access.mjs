import { tokenHash } from '../../dist/access.js';

const ADMIN_SESSION = 'synthetic_admin_session'.padEnd(43, '_');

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
 * Synthetic users: alice sees Acme, bob sees Riviera, and synthetic_admin sees
 * all customers and is already signed in.
 */
export class MemoryAccess {
  constructor(passwordHash) {
    this.users = new Map([
      [
        'synthetic_admin',
        {
          userId: 'synthetic_admin',
          role: 'admin',
          active: true,
          customerIds: [],
        },
      ],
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
    this.sessions = new Map([[tokenHash(ADMIN_SESSION), 'synthetic_admin']]);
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
}
