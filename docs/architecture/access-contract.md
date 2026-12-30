# Access contract

One fictional company uses the app. Operators create users; there is no signup.
An `admin` sees every customer. A `restricted` user sees only the customers
granted to them.

## Sessions

`POST /v1/sessions` accepts `{ "username": "alice", "password": "..." }` and
returns a random session token that expires after eight hours. Send it as
`X-Session-Token` on every other route except the health and demo routes.

- Passwords are stored as salted scrypt hashes, and tokens as SHA-256 hashes.
- `DELETE /v1/sessions` ends that session and returns `204`. The user's other
  sessions continue.
- A missing, expired, or ended session returns `401`, as does an inactive user's.
- Each sign-in deletes expired sessions.

Every failed sign-in returns the same `401`, and an unknown username costs the
same password check as a known one. After 10 failed attempts for a username
within 15 minutes of the first, further attempts return `429` with `Retry-After`,
even with the correct password. A successful sign-in clears the count, and
existing sessions are unaffected.

Counts live in the API process: a restart clears them, and several instances
would each keep their own. Anyone can delay another user's sign-in by failing it
on purpose.

### Demo visits

With `BI_DEMO=true`, anyone may start a visit without an account. `GET /v1/demo` says
whether they can, and `POST /v1/demo` answers as a sign-in does. Otherwise the `POST`
returns `404`.

- Each visit is a new user without a password, so visitors do not see each other's
  investigations unless one is shared.
- A visitor sees every customer and document, like an `admin`. Never use this mode with
  data that is not synthetic.
- An hourly task deletes visits that started more than 24 hours ago, with their
  investigations and shared links. Running `setup.sh` without `BI_DEMO` deletes them all.
- The API's database role still cannot write users. It calls two database functions
  that do only this, and `setup.sh` grants them only when `BI_DEMO=true`.

## Ownership and sharing

An investigation belongs to the user who started it, and a follow-up to the owner
of its parent. The owner is saved in the same statement that reserves the
investigation ID; if one cannot be saved, neither is. Investigations saved before
owners existed cannot be read.

An investigation is private until its owner shares it. `PUT
/v1/investigations/:id/share` shares it with its follow-ups, now and later, and
`DELETE` makes it private again. Only a first investigation can be shared, not a
follow-up on its own.

| User                                                   | Read | Follow up, share |
| ------------------------------------------------------ | ---- | ---------------- |
| Owner                                                  | Yes  | Yes              |
| Another user, when shared, who may see all it contains | Yes  | No               |
| Anyone else                                            | No   | No               |

“All it contains” means every customer in its scope and every document in its
evidence, checked against current grants and policies on each read. An
investigation of all customers can therefore be read only by an admin. Every refusal
is the same `404` as for an investigation that does not exist.

`GET /v1/investigations` lists only the user's own, never those shared with them,
and leaves out any whose customers they may no longer see.

## Customer scope

`permittedCustomerIds` in a request only narrows what the user may already see:

| User       | No IDs sent                   | IDs sent                              |
| ---------- | ----------------------------- | ------------------------------------- |
| Admin      | All customers                 | Those customers                       |
| Restricted | All customers granted to them | Those, or `403` if any is not granted |

A restricted user with no grants gets `403`. `GET /v1/investigation-options` lists
only customers the user may see, and gives the same `403`. The resolved customers are stored in
the record and passed unchanged to every metric, document, and operational read.

## Documents

Every document has an access policy that covers the whole document and all its
excerpts:

| Policy      | Who may read it                                               |
| ----------- | ------------------------------------------------------------- |
| `company`   | Any signed-in user                                            |
| `customers` | Admins, and users granted **every** customer the policy lists |
| `admin`     | Admins only                                                   |

Customer tags help a search find a document; they do not grant access. A tagged
document cannot be `company`, and a `customers` policy must cover every tag. A
document without a policy is rejected. Nothing infers confidentiality from text,
so whoever adds a document must list every customer it mentions or make it
`admin`.

## Revocation

Every request reloads the user's status and grants. Every read and follow-up of a
stored investigation then requires all of its customers to be granted, and all
its documents to be readable, under both the stored and the current policy. A
cross-source investigation also checks its parent's documents. If any check
fails, the investigation returns `404` and nothing reaches a model.

Deactivating a user, revoking a grant, or removing or reclassifying a document
therefore closes old answers too.

## Provisioning

Run `pnpm db:migrate`, build the API, then add a user:

```bash
BI_USER_PASSWORD=... DATABASE_URL=... pnpm --filter @executive-bi/api user:add alice restricted cust_acme
```

Use `admin` without customer IDs for full access. Duplicate usernames and grants
are rejected. To revoke access, delete rows from `app.user_customer_scopes` or
set `app.users.active` to `false`; the next request sees the change. Every API
instance requires an access store, including in tests and evaluations.
