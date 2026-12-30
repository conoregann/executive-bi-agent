# Synthetic cross-source acceptance benchmark

Contract: [cross-source investigations](../../docs/architecture/investigation-contract.md#cross-source).

Run `pnpm eval:cross-source` after building the workspace. It executes 47 synthetic
cases against the API and retained-answer boundaries: malformed plans and
synthesis, unknown citations, permissions, customer/date overrides, unsupported
questions, missing sources, contradictory CRM context, stale coverage, malicious
source instructions, restart reads, valid support hypotheses and the fifteen-second
planning limit. Every case specifies an executable assertion and stable ID.
A failed plan must complete with every approved source read, no hypotheses, and
`model_plan_unavailable`; it must never read a source outside the question.
Coverage cases distinguish a missing support feed from an explicitly complete
feed with no event for a permitted customer.

The JSON output separates deterministic contract results and measured harness
latency from live model quality and cost. The adapter is injected or disabled;
provider quality and cost remain `not_measured`. Passing this suite does not
establish model reasoning quality or production latency.

Package/API tests additionally verify PostgreSQL fixture parity, read-only role
isolation, retained cross-source reads with analytics unavailable, deterministic
usage deltas and waterfall reconciliation. The browser case completes MRR →
country → German accounts → scoped operational context and protected citations
at mobile width. No source coincidence is presented as a proven cause.

Provider tests separately verify Gemini structured proposals, credential headers,
blocked and truncated responses, invalid JSON and rate-limit failures using a
mock transport. Configuration tests verify explicit provider selection and no
silent provider fallback. These checks do not measure live Gemini quality.

`mixed-synthesis-stale-usage` retains valid pricing/support hypotheses while
rejecting the stale usage citation, adds the records that report another reason to
each, preserves observed evidence and reports a
partial synthesis warning. Package tests additionally cover unknown references,
stale contradictory references, unsupported facts and all-rejected proposals;
retained reads still reject tampered hypotheses.
