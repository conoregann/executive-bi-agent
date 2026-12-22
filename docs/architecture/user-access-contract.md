# User access contract

## Users

The local runtime serves one fictional company. Operators provision named users as `admin` or `restricted`; restricted users have explicit customer ID grants. There is no self-service signup or tenant selection. The API process uses writable `DATABASE_URL` for identity and investigation persistence, while analytics continue through the dedicated read-only role.

## Sessions

`POST /v1/sessions` accepts JSON `{ "username": "alice", "password": "..." }`. Valid credentials for an active user issue a random 43-character session token with an eight-hour expiry. Only its SHA-256 hash is persisted. Passwords use per-user salted scrypt hashes. The browser keeps the session token in memory, so a reload loses access. An inactive user cannot create a session or use an existing one. Expired sessions are refused, and each sign-in deletes them.

`DELETE /v1/sessions` with `X-Session-Token` ends that session and returns `204`; the user's other sessions continue. A session that has already ended returns `401`. The browser forgets its token first, and says so if the server could not end the session.

Every failed sign-in returns the same `401`, and an unknown username costs the same password check as a known one. After 10 failed attempts for a username within 15 minutes of the first, further attempts return `429` with `Retry-After`, even with the correct password. A successful sign-in clears the count, and existing sessions are unaffected. Counts live in the API process: a restart clears them, and several instances would each keep their own. Anyone can therefore delay another user's sign-in by failing it on purpose.

## Investigation ownership

Every investigation endpoint, including question resolution, requires `X-Session-Token`. There is no separate credential for an investigation. A stored investigation belongs to the user who started it, and a follow-up to the owner of its parent. The owner is saved in the same statement that reserves the investigation ID, before any tool runs; if one cannot be saved, neither is. Session, ownership and current grants are checked for record, answer, evidence and follow-up access. Missing/expired sessions return `401`; another user's investigation returns `404`. Investigations saved before owners existed cannot be read.

## Customer scope

The request field `permittedCustomerIds` is retained for wire compatibility but is only a requested filter. For a restricted user, omitted IDs resolve to the user's current grant list. Explicit IDs must all be granted or the request returns `403` before tool execution. An admin may request all customers by omitting IDs. A restricted user with no grants cannot create an investigation. The resolved IDs are retained in the record and passed unchanged to every metric, document and operational tool.

## Revocation

On every protected read and follow-up, the server reloads the user's active status and current grants. A restricted user may read a retained investigation only while all its customer IDs remain granted. Revoking one grant or deactivating the user blocks subsequent reads, including answer and evidence, even with the original session. Follow-ups inherit the retained scope and cannot use another user's parent.

## Provisioning

For local setup, run `pnpm db:migrate` and build the API, then provision users with `BI_USER_PASSWORD=... DATABASE_URL=... pnpm --filter @executive-bi/api user:add alice restricted cust_acme`. Use `admin` with no customer IDs for a full-scope user. The command rejects duplicate usernames and grants. Operators revoke access by deleting rows from `app.user_customer_scopes` or setting `app.users.active = false`; the next request observes that change. Protect credentials and the writable database URL as application secrets. Every API instance requires an access store, including in tests and evaluations; there is no mode without sign-in.
