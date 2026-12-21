/** Synthetic users for access tests: alice sees Acme, bob sees Riviera. */
export class MemoryAccess {
  constructor(passwordHash) {
    this.users = new Map([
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
    this.sessions = new Map();
    this.owners = new Map();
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
  async owner(id) {
    return this.owners.get(id);
  }
  async bind(id, userId) {
    this.owners.set(id, userId);
  }
}
