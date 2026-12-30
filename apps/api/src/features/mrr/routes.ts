import {
  readAnswer,
  type InvestigationResult,
  type MrrDeclineInvestigationService,
} from '@executive-bi/investigations';
import type { SubscriptionMonthRepository } from '@executive-bi/analytics';
import {
  investigationEvidenceSchema,
  investigationOptionsSchema,
  previousMonthOf,
  investigationFailureSchema,
  investigationListSchema,
  investigationPathSchema,
  investigationResponseSchema,
  mrrDeclineRequestSchema,
  storedInvestigationRecordSchema,
  type InvestigationOptions,
  type QuestionResolution,
} from '@executive-bi/schemas';
import type { InvestigationModel } from '@executive-bi/ai';
import { AttemptLimit, VisitorLimits } from '../../limits.js';
import { ModelBudgetError } from '../../model-budget.js';
import { resolveQuestionWithModel } from './read-with-model.js';
import { resolveQuestionRequestSchema } from '@executive-bi/schemas';
import { parseJson } from '../../http/json.js';
import {
  canReadDocument,
  type DocumentAccess,
  type KnowledgeViewer,
} from '@executive-bi/retrieval';
import {
  newToken,
  tokenHash,
  verifyPassword,
  UNKNOWN_USER_HASH,
  resolveScope,
  permitsRecord,
  type AccessStore,
  type UserAccess,
} from '../../access.js';
const INVESTIGATIONS_PATH = '/v1/investigations';
const QUESTION_PATH = '/v1/investigations/resolve-question';
const OPTIONS_PATH = '/v1/investigation-options';
const SESSIONS_PATH = '/v1/sessions';
const DEMO_PATH = '/v1/demo';
const SESSION_MS = 8 * 60 * 60 * 1000;
/** The most saved investigations one history lists. */
const HISTORY_LIMIT = 100;
const STORED_PATH =
  /^\/v1\/investigations\/([A-Za-z0-9_-]{1,100})(?:\/evidence\/([A-Za-z0-9_-]{1,100})|\/(follow-ups|answer|share))?$/u;

/** Names a path without its IDs, which callers choose. */
export function routeTemplate(pathname: string): string | undefined {
  if (
    [
      SESSIONS_PATH,
      DEMO_PATH,
      OPTIONS_PATH,
      INVESTIGATIONS_PATH,
      QUESTION_PATH,
    ].includes(pathname)
  )
    return pathname;
  const match = STORED_PATH.exec(pathname);
  if (!match) return undefined;
  const [, , evidenceId, action] = match;
  if (evidenceId !== undefined)
    return '/v1/investigations/:id/evidence/:evidenceId';
  return `/v1/investigations/:id${action === undefined ? '' : `/${action}`}`;
}

export class MrrDeclineApi {
  /** Failed sign-ins per username. */
  private readonly signIns = new AttemptLimit(10, 15 * 60 * 1000);
  private readonly visitors = new VisitorLimits();

  constructor(
    private readonly investigation: MrrDeclineInvestigationService,
    private readonly access: AccessStore,
    private readonly source: Pick<
      SubscriptionMonthRepository,
      'customers' | 'months'
    >,
    private readonly documentPolicies?: ReadonlyMap<string, DocumentAccess>,
    private readonly model?: InvestigationModel,
    /** Whether anyone may start a visit without an account. */
    private readonly demo = false,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    if (pathname === SESSIONS_PATH && request.method === 'POST')
      return this.login(request);
    if (pathname === DEMO_PATH) return this.visit(request);
    const user = await this.authenticate(request);
    if (!user) return unauthorized();
    if (user.visitor && request.method === 'POST') {
      const waitSeconds = this.visitors.beginRun();
      if (waitSeconds !== undefined) return demoBusy(waitSeconds);
    }
    if (pathname === SESSIONS_PATH && request.method === 'DELETE') {
      await this.access.deleteSession(
        tokenHash(request.headers.get('x-session-token')!),
      );
      return new Response(null, { status: 204 });
    }
    if (pathname === OPTIONS_PATH && request.method === 'GET') {
      const options = await this.options(user);
      return options ? Response.json(options) : forbidden();
    }
    if (pathname === QUESTION_PATH && request.method === 'POST') {
      if (!request.headers.get('content-type')?.includes('application/json'))
        return invalidResponse('Content-Type must be application/json.');
      const body = await parseJson(request);
      if (!body.ok) return invalidResponse(body.error);
      const parsed = resolveQuestionRequestSchema.safeParse(body.value);
      if (!parsed.success) return invalidResponse(parsed.error.message);
      const options = await this.options(user);
      if (!options) return forbidden();
      return Response.json(
        await this.resolveQuestion(parsed.data.question, options),
      );
    }
    if (pathname === INVESTIGATIONS_PATH && request.method === 'GET')
      return this.history(user);
    const detail = STORED_PATH.exec(pathname);
    if (detail) return this.fetchStored(request, user, detail);
    if (request.method !== 'POST' || pathname !== INVESTIGATIONS_PATH) {
      return Response.json(
        { status: 'not_found', error: 'Route not found.' },
        { status: 404 },
      );
    }
    if (!request.headers.get('content-type')?.includes('application/json')) {
      return invalidResponse('Content-Type must be application/json.');
    }

    const body = await parseJson(request);
    if (!body.ok) return invalidResponse(body.error);
    const parsed = mrrDeclineRequestSchema.safeParse(body.value);
    if (!parsed.success) return invalidResponse(parsed.error.message);

    const scope = resolveScope(user, parsed.data.permittedCustomerIds);
    if (!scope) return forbidden();
    const result = await this.investigation.start(
      {
        ...parsed.data,
        ...(scope.length ? { permittedCustomerIds: scope } : {}),
      },
      viewerFor(user),
      user.userId,
    );
    return resultResponse(result);
  }

  /** Says when the rules had to read a question alone for lack of budget. */
  private async resolveQuestion(
    question: string,
    options: InvestigationOptions,
  ): Promise<QuestionResolution> {
    const { model } = this;
    if (!model) return resolveQuestionWithModel(question, options, undefined);
    let budgetSpent = false;
    const resolution = await resolveQuestionWithModel(question, options, {
      complete: (...call) =>
        model.complete(...call).catch((error: unknown) => {
          budgetSpent = error instanceof ModelBudgetError;
          throw error;
        }),
    });
    return budgetSpent ? { ...resolution, modelBudgetSpent: true } : resolution;
  }

  /** The user's own investigations that their current customers still allow. */
  private async history(user: UserAccess): Promise<Response> {
    const saved = await this.investigation.listInvestigations(
      user.userId,
      HISTORY_LIMIT,
    );
    return Response.json(
      investigationListSchema.parse({
        status: 'ok',
        investigations: saved
          .filter(({ record }) =>
            permitsRecord(user, record.permittedCustomerIds),
          )
          .map(({ record, createdAt }) => ({
            investigationId: record.investigationId,
            month: record.month,
            permittedCustomerIds: record.permittedCustomerIds,
            createdAt,
          })),
      }),
    );
  }

  /** The customers this user may see, and the months that can be compared. */
  private async options(
    user: UserAccess,
  ): Promise<InvestigationOptions | undefined> {
    const scope = resolveScope(user);
    if (!scope) return undefined;
    const [customers, months] = await Promise.all([
      this.source.customers(scope.length ? scope : undefined),
      this.source.months(),
    ]);
    const complete = new Set(
      months.flatMap(({ month, status }) =>
        status === 'complete' ? [month] : [],
      ),
    );
    return investigationOptionsSchema.parse({
      status: 'ok',
      customers,
      months: months.map(({ month }) => ({
        month,
        available: complete.has(month) && complete.has(previousMonthOf(month)),
      })),
    });
  }

  private async login(request: Request): Promise<Response> {
    if (!request.headers.get('content-type')?.includes('application/json'))
      return invalidResponse('Content-Type must be application/json.');
    const body = await parseJson(request);
    if (!body.ok || !body.value || typeof body.value !== 'object')
      return unauthorized();
    const { username, password } = body.value as Record<string, unknown>;
    if (
      typeof username !== 'string' ||
      typeof password !== 'string' ||
      username.length > 100 ||
      password.length > 1024
    )
      return unauthorized();
    const waitSeconds = this.signIns.begin(username);
    if (waitSeconds !== undefined) return tooManyAttempts(waitSeconds);
    const credentials = await this.access.credentials(username);
    const matches = await verifyPassword(
      password,
      credentials?.passwordHash ?? UNKNOWN_USER_HASH,
    );
    if (!credentials || !matches) return unauthorized();
    const user = await this.access.user(credentials.userId);
    if (!user?.active) return unauthorized();
    this.signIns.reset(username);
    const token = newToken();
    const expiresAt = new Date(Date.now() + SESSION_MS);
    await this.access.saveSession(tokenHash(token), user.userId, expiresAt);
    return sessionResponse(token, expiresAt, user);
  }

  /** Tells the page whether this is a demo, and signs a new visitor in. */
  private async visit(request: Request): Promise<Response> {
    if (request.method === 'GET')
      return Response.json({ status: 'ok', available: this.demo });
    if (!this.demo || request.method !== 'POST') return notFound();
    // Another site cannot send this type, so it cannot start visits.
    if (!request.headers.get('content-type')?.includes('application/json'))
      return invalidResponse('Content-Type must be application/json.');
    const waitSeconds = this.visitors.beginVisit();
    if (waitSeconds !== undefined) return demoBusy(waitSeconds);
    const token = newToken();
    const expiresAt = new Date(Date.now() + SESSION_MS);
    const userId = await this.access.startVisit(tokenHash(token), expiresAt);
    const user = await this.access.user(userId);
    return user ? sessionResponse(token, expiresAt, user) : unauthorized();
  }

  private async authenticate(
    request: Request,
  ): Promise<UserAccess | undefined> {
    const token = request.headers.get('x-session-token');
    if (!token || !/^[A-Za-z0-9_-]{43}$/u.test(token)) return undefined;
    const userId = await this.access.sessionUser(tokenHash(token));
    if (!userId) return undefined;
    const user = await this.access.user(userId);
    return user?.active ? user : undefined;
  }

  private async fetchStored(
    request: Request,
    user: UserAccess,
    path: RegExpExecArray,
  ): Promise<Response> {
    const [, investigationId, evidenceId, action] = path;
    const found = await this.investigation.getInvestigation(
      investigationId!,
      user.userId,
    );
    if (
      found.status !== 'ok' ||
      !permitsRecord(user, found.record.permittedCustomerIds) ||
      !permitsRetainedDocuments(
        // A cross-source answer also returns its parent's evidence.
        found.record.kind === 'mrr_cross_source'
          ? [...found.evidence, ...(found.parent?.evidence ?? [])]
          : found.evidence,
        viewerFor(user),
        this.documentPolicies,
      )
    )
      return notFound();
    if (action === 'share') {
      // Only a whole investigation is shared, and only by its owner.
      if (!found.owned || found.record.kind !== 'mrr_decline')
        return notFound();
      if (request.method !== 'PUT' && request.method !== 'DELETE')
        return notFound();
      const shared = request.method === 'PUT';
      await this.investigation.setShared(investigationId!, user.userId, shared);
      return Response.json({ status: 'ok', shared });
    }
    if (action === 'follow-ups' && request.method === 'GET')
      return Response.json(
        investigationPathSchema.parse({
          status: 'ok',
          owned: found.owned,
          shared: found.shared,
          records: await this.investigation.listFollowUps(investigationId!),
        }),
      );
    const followUp = action === 'follow-ups';
    if (request.method !== (followUp ? 'POST' : 'GET')) return notFound();
    if (followUp) {
      if (!request.headers.get('content-type')?.includes('application/json'))
        return invalidResponse('Content-Type must be application/json.');
      const body = await parseJson(request);
      if (!body.ok) return invalidResponse(body.error);
      const result = await this.investigation.followUp(
        investigationId!,
        user.userId,
        body.value,
        viewerFor(user),
      );
      return result.status === 'not_found'
        ? notFound()
        : resultResponse(result);
    }
    if (action === 'answer') {
      const result = readAnswer(found);
      return Response.json(result, {
        status: result.status === 'ok' ? 200 : 422,
      });
    }
    if (evidenceId !== undefined) {
      const evidence = found.evidence.find(
        (item) => item.evidenceId === evidenceId,
      );
      if (!evidence) return notFound();
      return Response.json({
        status: 'ok',
        evidence: investigationEvidenceSchema.parse(evidence),
      });
    }
    return Response.json({
      status: 'ok',
      record: storedInvestigationRecordSchema.parse(found.record),
    });
  }
}

function viewerFor({ role, customerIds }: UserAccess): KnowledgeViewer {
  return { role, customerIds };
}

function permitsRetainedDocuments(
  evidence: readonly {
    type: string;
    sourceRef: string;
    scope: Record<string, unknown>;
    content: Record<string, unknown>;
  }[],
  viewer: KnowledgeViewer,
  policies?: ReadonlyMap<string, DocumentAccess>,
): boolean {
  return evidence.every((item) => {
    if (item.type === 'document_chunk') {
      const documentId = item.scope.documentId;
      return (
        typeof documentId === 'string' &&
        item.sourceRef.startsWith(`${documentId}:chunk:`) &&
        canReadDocument(item.scope.documentAccess as DocumentAccess, viewer) &&
        (!policies ||
          canReadDocument(policies.get(documentId) as DocumentAccess, viewer))
      );
    }
    // Cross-source records saved before parents were linked hold a copy here.
    const nested = item.content.evidence;
    return (
      !Array.isArray(nested) ||
      permitsRetainedDocuments(nested, viewer, policies)
    );
  });
}

function sessionResponse(
  sessionToken: string,
  expiresAt: Date,
  { role, customerIds }: UserAccess,
): Response {
  return Response.json({
    status: 'ok',
    sessionToken,
    expiresAt: expiresAt.toISOString(),
    role,
    customerIds,
  });
}

function unauthorized(): Response {
  return Response.json(
    { status: 'unauthorized', error: 'Valid user session required.' },
    { status: 401 },
  );
}

function tooManyAttempts(waitSeconds: number): Response {
  return Response.json(
    {
      status: 'too_many_attempts',
      error: 'Too many sign-in attempts. Try again later.',
    },
    { status: 429, headers: { 'retry-after': String(waitSeconds) } },
  );
}

function demoBusy(waitSeconds: number): Response {
  return Response.json(
    {
      status: 'too_many_requests',
      error: 'The demo has reached its daily limit. Try again later.',
    },
    { status: 429, headers: { 'retry-after': String(waitSeconds) } },
  );
}

function forbidden(): Response {
  return Response.json(
    { status: 'forbidden', error: 'Requested customer scope is unavailable.' },
    { status: 403 },
  );
}

function notFound(): Response {
  return Response.json(
    { status: 'not_found', error: 'Resource not found.' },
    { status: 404 },
  );
}

function invalidResponse(error: string): Response {
  return resultResponse({ status: 'invalid_request', error });
}

const RESULT_STATUS: Record<InvestigationResult['status'], number> = {
  completed: 201,
  blocked: 422,
  invalid_request: 400,
  unsupported: 422,
  invalid_parent: 422,
  conflict: 409,
};

function resultResponse(result: InvestigationResult): Response {
  const schema =
    'record' in result
      ? investigationResponseSchema
      : investigationFailureSchema;
  return Response.json(schema.parse(result), {
    status: RESULT_STATUS[result.status],
  });
}
