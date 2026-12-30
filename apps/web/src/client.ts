import {
  churnFollowUpAnswerSchema,
  churnFollowUpRequestSchema,
  countryFollowUpAnswerSchema,
  countryFollowUpRequestSchema,
  crossSourceAnswerSchema,
  crossSourceRequestSchema,
  customerFollowUpAnswerSchema,
  customerFollowUpRequestSchema,
  investigationAnswerSchema,
  investigationEvidenceSchema,
  investigationListSchema,
  investigationOptionsSchema,
  investigationPathSchema,
  investigationResponseSchema,
  mrrDeclineRecordSchema,
  mrrDeclineRequestSchema,
  resolveQuestionRequestSchema,
  resolveQuestionResponseSchema,
  type InvestigationResponse,
} from '@executive-bi/schemas';

let sessionToken: string | undefined;
/** Whether this server lets visitors in without an account. */
export async function readDemo(): Promise<boolean> {
  const response = await fetch('/v1/demo', { cache: 'no-store' });
  const body = (await response.json()) as { available?: unknown };
  return body.available === true;
}
export async function startVisit() {
  const response = await fetch('/v1/demo', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
    cache: 'no-store',
  });
  if (response.status === 429)
    throw new Error('The demo is busy. Please try again later.');
  if (!response.ok) throw new Error('The demo is unavailable.');
  await keepSession(response);
}
export async function login(username: string, password: string) {
  const response = await fetch('/v1/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
    cache: 'no-store',
  });
  if (response.status === 429)
    throw new Error('Too many sign-in attempts. Try again in 15 minutes.');
  if (!response.ok) throw new Error('Sign in failed. Check your credentials.');
  await keepSession(response);
}
async function keepSession(response: Response) {
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== 'object' ||
    !('sessionToken' in body) ||
    typeof body.sessionToken !== 'string'
  )
    throw new Error('Sign in failed.');
  sessionToken = body.sessionToken;
}
/** Forgets the session here at once, then ends it on the server. */
export async function signOut() {
  const token = sessionToken;
  sessionToken = undefined;
  if (!token) return;
  const response = await fetch('/v1/sessions', {
    method: 'DELETE',
    headers: { 'x-session-token': token },
  }).catch(() => undefined);
  // 401 means the session had already ended.
  if (!response?.ok && response?.status !== 401)
    throw new Error(
      'Signed out here, but the server could not end your session. It expires within eight hours.',
    );
}
async function sessionFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  return fetch(input, {
    ...init,
    headers: {
      ...Object.fromEntries(new Headers(init.headers)),
      ...(sessionToken ? { 'x-session-token': sessionToken } : {}),
    },
  });
}

export async function readJson(response: Response): Promise<unknown> {
  if (response.status === 429)
    throw new Error('Too many requests. Wait a while, then try again.');
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok && response.status !== 422)
    throw new Error(
      response.status === 401 || response.status === 404
        ? 'Investigation access unavailable. Start a new investigation.'
        : 'Investigation service unavailable. Please try again.',
    );
  return body;
}
async function postJson(path: string, body: unknown): Promise<unknown> {
  const response = await sessionFetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  return readJson(response);
}

/** The customers and months the signed-in user can ask about. */
export async function readOptions() {
  const response = await sessionFetch('/v1/investigation-options', {
    cache: 'no-store',
  });
  if (response.status === 403)
    throw new Error(
      'You do not have access to any customers yet. Ask an administrator.',
    );
  const parsed = investigationOptionsSchema.safeParse(
    await response.json().catch(() => null),
  );
  if (!parsed.success)
    throw new Error('The service is unavailable. Try signing in again.');
  return parsed.data;
}

type StoredRecord = InvestigationResponse['record'];

/** Accepts only an investigation of the kind that was requested. */
function parseInvestigation<Kind extends StoredRecord['kind']>(
  json: unknown,
  kind: Kind,
  failure: string,
) {
  const parsed = investigationResponseSchema.safeParse(json);
  if (!parsed.success || parsed.data.record.kind !== kind)
    throw new Error(failure);
  return {
    ...parsed.data,
    record: parsed.data.record as Extract<StoredRecord, { kind: Kind }>,
  };
}

/** Reads one of the user's own lists, or a stored investigation. */
async function getJson(path: string) {
  return readJson(await sessionFetch(path, { cache: 'no-store' }));
}

const investigationPath = (id: string) =>
  `/v1/investigations/${encodeURIComponent(id)}`;

/** The user's saved investigations, newest first. */
export async function readHistory() {
  const parsed = investigationListSchema.safeParse(
    await getJson('/v1/investigations'),
  );
  if (!parsed.success)
    throw new Error('Past investigations are unavailable. Please try again.');
  return parsed.data.investigations;
}

/** A saved investigation, its follow-ups, and whether this user may add more. */
export async function readSaved(id: string) {
  const [stored, path] = await Promise.all([
    getJson(investigationPath(id)),
    getJson(`${investigationPath(id)}/follow-ups`),
  ]).catch(() => {
    throw new Error(
      'This investigation does not exist, or you do not have access to it.',
    );
  });
  const record = mrrDeclineRecordSchema.safeParse(
    (stored as { record?: unknown } | null)?.record,
  );
  const parsed = investigationPathSchema.safeParse(path);
  if (!record.success || !parsed.success)
    throw new Error('This link does not open an investigation.');
  return { record: record.data, ...parsed.data };
}

export async function setShared(id: string, shared: boolean) {
  const response = await sessionFetch(`${investigationPath(id)}/share`, {
    method: shared ? 'PUT' : 'DELETE',
  });
  if (!response.ok)
    throw new Error('Sharing could not be changed. Please try again.');
}

const followUpsPath = (id: string) =>
  `/v1/investigations/${encodeURIComponent(id)}/follow-ups`;

/** Reads the answer, which is undefined when the evidence is insufficient. */
async function getAnswer(id: string): Promise<unknown> {
  const response = await sessionFetch(
    `/v1/investigations/${encodeURIComponent(id)}/answer`,
    { cache: 'no-store' },
  );
  const body = await readJson(response);
  return body && typeof body === 'object' && 'answer' in body
    ? body.answer
    : undefined;
}

export async function startInvestigation(
  month: string,
  customerIds: readonly string[],
) {
  const request = mrrDeclineRequestSchema.safeParse({
    investigationId: crypto.randomUUID(),
    month,
    ...(customerIds.length ? { permittedCustomerIds: customerIds } : {}),
  });
  if (!request.success)
    throw new Error('Choose a month and at most 50 customers.');
  return parseInvestigation(
    await postJson('/v1/investigations', request.data),
    'mrr_decline',
    'The service returned an invalid response. Please try again.',
  );
}
export async function readAnswer(id: string) {
  const answer = await getAnswer(id);
  if (answer === undefined)
    throw new Error(
      'The stored evidence is insufficient for an executive answer.',
    );
  const parsed = investigationAnswerSchema.safeParse(answer);
  if (!parsed.success)
    throw new Error(
      'The service returned an invalid answer. Please try again.',
    );
  return parsed.data;
}
export async function readEvidence(id: string, evidenceId: string) {
  const response = await sessionFetch(
    `/v1/investigations/${encodeURIComponent(id)}/evidence/${encodeURIComponent(evidenceId)}`,
    { cache: 'no-store' },
  );
  return investigationEvidenceSchema.parse(
    ((await readJson(response)) as { evidence: unknown }).evidence,
  );
}

export async function resolveQuestion(question: string) {
  const request = resolveQuestionRequestSchema.safeParse({ question });
  if (!request.success)
    throw new Error('Enter a question of at most 1000 characters.');
  const response = await sessionFetch('/v1/investigations/resolve-question', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request.data),
    cache: 'no-store',
  });
  const parsed = resolveQuestionResponseSchema.safeParse(
    await readJson(response),
  );
  if (!parsed.success)
    throw new Error(
      'The service returned an invalid resolution. Please try again.',
    );
  return parsed.data;
}

export async function startCountryFollowUp(id: string, question?: string) {
  const json = await postJson(
    followUpsPath(id),
    countryFollowUpRequestSchema.parse({
      kind: 'mrr_country_follow_up',
      investigationId: crypto.randomUUID(),
      question,
    }),
  );
  if (
    json &&
    typeof json === 'object' &&
    'status' in json &&
    (json.status === 'unsupported' || json.status === 'invalid_parent')
  )
    throw new Error(
      json.status === 'unsupported'
        ? 'Only “Break that down by country” is supported. Start a new investigation for different dates, metrics or filters.'
        : 'A completed parent investigation with usable evidence is required.',
    );
  return parseInvestigation(
    json,
    'mrr_country_follow_up',
    'The service returned an invalid follow-up. Please try again.',
  );
}
export async function readCountryFollowUpAnswer(id: string) {
  const parsed = countryFollowUpAnswerSchema.safeParse(await getAnswer(id));
  if (!parsed.success)
    throw new Error('Retained country evidence is insufficient for an answer.');
  return parsed.data;
}

export async function startChurnFollowUp(id: string) {
  const body = churnFollowUpRequestSchema.parse({
    kind: 'customer_churn_follow_up',
    investigationId: crypto.randomUUID(),
  });
  return parseInvestigation(
    await postJson(followUpsPath(id), body),
    'customer_churn_follow_up',
    'The service returned an invalid churn follow-up.',
  );
}
export async function readChurnFollowUpAnswer(id: string) {
  const parsed = churnFollowUpAnswerSchema.safeParse(await getAnswer(id));
  if (!parsed.success)
    throw new Error(
      'Retained customer churn evidence is insufficient for an answer.',
    );
  return parsed.data;
}

export async function startCustomerFollowUp(
  id: string,
  country: string | null,
) {
  const body = customerFollowUpRequestSchema.parse({
    kind: 'mrr_customer_follow_up',
    investigationId: crypto.randomUUID(),
    country,
  });
  return parseInvestigation(
    await postJson(followUpsPath(id), body),
    'mrr_customer_follow_up',
    'Customer drill-down unavailable. A completed country comparison is required.',
  );
}
export async function readCustomerFollowUpAnswer(id: string) {
  const parsed = customerFollowUpAnswerSchema.safeParse(await getAnswer(id));
  if (!parsed.success)
    throw new Error(
      'Retained customer evidence is insufficient for an answer.',
    );
  return parsed.data;
}

export async function investigateCrossSource(id: string, question: string) {
  const body = crossSourceRequestSchema.parse({
    kind: 'mrr_cross_source',
    investigationId: crypto.randomUUID(),
    question,
  });
  const { status, record, warnings } = parseInvestigation(
    await postJson(followUpsPath(id), body),
    'mrr_cross_source',
    'The service returned an invalid cross-source follow-up.',
  );
  if (status === 'blocked')
    throw new Error(`Investigation blocked: ${warnings.join(' ')}`);
  const { investigationId } = record;
  return {
    answer: await readCrossSourceAnswer(investigationId),
    investigationId,
  };
}
export async function readCrossSourceAnswer(id: string) {
  const parsed = crossSourceAnswerSchema.safeParse(await getAnswer(id));
  if (!parsed.success)
    throw new Error('Retained context is insufficient for an answer.');
  return parsed.data;
}
