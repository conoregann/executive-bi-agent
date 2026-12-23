import {
  nextMonthOf,
  previousMonthOf,
  type ComparisonEvidenceRoles,
  type InvestigationEvidence,
} from '@executive-bi/schemas';
import type {
  InvestigationRecord,
  InvestigationStore,
  KnowledgeViewer,
  MrrDeclineTools,
  StepFailureReporter,
  StoredRecord,
} from './index.js';

export type ToolResult<T> = {
  status: 'ok' | 'invalid_request' | 'data_unavailable';
  value?: T;
  evidence: readonly InvestigationEvidence[];
  warnings: readonly string[];
  error?: string;
};

export type FollowUpRecord = Extract<
  StoredRecord,
  { parentInvestigationId: string }
>;

/** A stored investigation, with the one its record names as its parent. */
export type InvestigationSource = {
  record: StoredRecord;
  evidence: readonly InvestigationEvidence[];
  parent?: InvestigationSource | undefined;
  /** The user who started it. Its follow-ups belong to the same user. */
  ownerId: string;
  shared?: boolean;
};

/** How a run ended, before it is stored. Blocked runs have no roles. */
export type InvestigationOutcome = {
  status: 'completed' | 'blocked';
  evidence: readonly InvestigationEvidence[];
  roles?: object | undefined;
  /** Record fields found by the run. */
  fields?: Readonly<Record<string, unknown>>;
  warnings: readonly string[];
  /** Why a run was blocked. It is returned to the caller, not stored. */
  error?: string | undefined;
};

type RunStep = <T>(
  step: string,
  call: () => Promise<ToolResult<T>>,
  failureWarning?: string,
) => Promise<ToolResult<T>>;

/** What a first investigation, which has no parent, adds to the engine. */
export interface InvestigationDefinition<
  Input extends {
    investigationId: string;
    month: string;
    permittedCustomerIds?: readonly string[] | undefined;
  },
  Result extends InvestigationRecord,
> {
  kind: Result['kind'];
  request: RequestSchema<Input>;
  record: { parse(record: unknown): Result };
  steps: Result['plan']['steps'];
  maximumToolCalls: Result['plan']['maximumToolCalls'];
  /** Runs the steps in order, and may stop early by returning `blocked`. */
  run(
    context: { tools: MrrDeclineTools; runStep: RunStep },
    input: Input,
    viewer: KnowledgeViewer,
  ): Promise<InvestigationOutcome>;
}

type RequestSchema<Input> = {
  safeParse(
    input: unknown,
  ):
    | { success: true; data: Input }
    | { success: false; error: { message: string } };
};

/** What every follow-up adds to the engine. */
interface FollowUpBase<
  Input extends { investigationId: string },
  Result extends FollowUpRecord,
> {
  kind: Result['kind'];
  /** Whether a completed investigation can be extended by this follow-up. */
  acceptsParent(parent: InvestigationSource): boolean;
  request: RequestSchema<Input>;
  /** Why this follow-up cannot serve a well-formed request, if it cannot. */
  rejects?(
    input: Input,
    parent: InvestigationSource,
  ): { status: 'invalid_request' | 'unsupported'; error: string } | undefined;
  record: { parse(record: unknown): Result };
}

/** A follow-up that compares two months with one metric tool. */
export interface FollowUpDefinition<
  Input extends { investigationId: string },
  Result extends FollowUpRecord,
> extends FollowUpBase<Input, Result> {
  /** Record fields that come from the request. */
  fields?(input: Input): Readonly<Record<string, unknown>>;
  steps: Result['plan']['steps'];
  maximumToolCalls: Result['plan']['maximumToolCalls'];
  /** The tool that serves the steps, named when a failure is reported. */
  tool: string;
  run(
    tools: MrrDeclineTools,
    parent: InvestigationSource,
    input: Input,
  ): Promise<ToolResult<unknown>>;
  /** Rebuilds the answer. A result it rejects is stored as blocked. */
  answer(
    record: Result,
    evidence: readonly InvestigationEvidence[],
    parent: InvestigationSource,
  ): { status: 'ok' | 'answer_unavailable' };
  blockedWarning: string;
}

/** A follow-up that chooses its steps before its plan is reserved. */
export interface PlannedFollowUpDefinition<
  Input extends { investigationId: string },
  Result extends FollowUpRecord,
> extends FollowUpBase<Input, Result> {
  prepare(
    context: { runStep: RunStep },
    parent: InvestigationSource,
    input: Input,
  ): Promise<{
    plan: Omit<Result['plan'], 'investigationId'>;
    run(): Promise<InvestigationOutcome>;
  }>;
}

/**
 * Runs every investigation the same way: reserve the plan, run its steps,
 * reconcile the evidence, then store one immutable completed or blocked record.
 */
export class InvestigationEngine {
  constructor(
    private readonly tools: MrrDeclineTools,
    private readonly store: InvestigationStore,
    private readonly onStepFailure?: StepFailureReporter,
  ) {}

  async start<
    Input extends {
      investigationId: string;
      month: string;
      permittedCustomerIds?: readonly string[] | undefined;
    },
    Result extends InvestigationRecord,
  >(
    definition: InvestigationDefinition<Input, Result>,
    input: unknown,
    viewer: KnowledgeViewer,
    ownerId: string,
  ) {
    const request = definition.request.safeParse(input);
    if (!request.success)
      return {
        status: 'invalid_request' as const,
        error: request.error.message,
      };
    const { investigationId, month, permittedCustomerIds = [] } = request.data;
    const base = {
      investigationId,
      kind: definition.kind,
      month,
      permittedCustomerIds,
      plan: planOf(investigationId, definition),
    };
    return this.execute(definition.record, base, ownerId, () =>
      definition.run(
        {
          tools: this.tools,
          runStep: (...step) => this.runStep(...step),
        },
        request.data,
        viewer,
      ),
    );
  }

  /** The caller must already have checked access to the parent. */
  async followUp<
    Input extends { investigationId: string },
    Result extends FollowUpRecord,
  >(
    definition: FollowUpDefinition<Input, Result>,
    parent: InvestigationSource,
    input: unknown,
  ) {
    const accepted = accept(definition, parent, input);
    if (accepted.status !== 'ok') return accepted;
    const base = {
      ...definition.fields?.(accepted.input),
      ...accepted.base,
      plan: planOf(accepted.input.investigationId, definition),
    };
    return this.execute(definition.record, base, parent.ownerId, async () => {
      const result = await this.runStep(definition.tool, () =>
        definition.run(this.tools, parent, accepted.input),
      );
      const { evidence } = result;
      const completed: InvestigationOutcome = {
        status: 'completed',
        evidence,
        roles: comparisonRoles(evidence),
        warnings: result.warnings,
      };
      return isUsable(result) &&
        definition.answer(
          recordOf(definition.record, base, completed),
          evidence,
          parent,
        ).status === 'ok'
        ? completed
        : {
            status: 'blocked',
            evidence,
            warnings: [...result.warnings, definition.blockedWarning],
          };
    });
  }

  /** The caller must already have checked access to the parent. */
  async plannedFollowUp<
    Input extends { investigationId: string },
    Result extends FollowUpRecord,
  >(
    definition: PlannedFollowUpDefinition<Input, Result>,
    parent: InvestigationSource,
    input: unknown,
  ) {
    const accepted = accept(definition, parent, input);
    if (accepted.status !== 'ok') return accepted;
    const prepared = await definition.prepare(
      { runStep: (...step) => this.runStep(...step) },
      parent,
      accepted.input,
    );
    const { investigationId } = accepted.input;
    return this.execute(
      definition.record,
      { ...accepted.base, plan: { investigationId, ...prepared.plan } },
      parent.ownerId,
      () => prepared.run(),
    );
  }

  /** Reserves the plan before the run starts, then stores one final record. */
  private async execute<Result extends StoredRecord>(
    schema: { parse(record: unknown): Result },
    base: { investigationId: string; plan: object },
    ownerId: string,
    run: () => Promise<InvestigationOutcome>,
  ) {
    if (!(await this.store.reserve(base.plan as Result['plan'], ownerId)))
      return {
        status: 'conflict' as const,
        error: 'investigationId has already been used.',
      };
    const outcome = await run();
    const record = recordOf(schema, base, outcome);
    deepFreeze(record);
    await this.store.finalize(base.investigationId, record, outcome.evidence);
    return {
      status: record.status,
      record,
      warnings: record.warnings,
      ...(outcome.error === undefined ? {} : { error: outcome.error }),
    };
  }

  /** A failing tool is reported and becomes unavailable data, never an answer. */
  async runStep<T>(
    step: string,
    call: () => Promise<ToolResult<T>>,
    failureWarning = 'tool_execution_failed',
  ): Promise<ToolResult<T>> {
    try {
      return await call();
    } catch (error) {
      this.onStepFailure?.(step, error);
      return {
        status: 'data_unavailable',
        evidence: [],
        warnings: [failureWarning],
      };
    }
  }
}

/** Checks the parent, then the request, before anything runs. */
function accept<
  Input extends { investigationId: string },
  Result extends FollowUpRecord,
>(
  definition: FollowUpBase<Input, Result>,
  parent: InvestigationSource,
  input: unknown,
) {
  if (parent.record.status !== 'completed' || !definition.acceptsParent(parent))
    return { status: 'invalid_parent' as const };
  const request = definition.request.safeParse(input);
  if (!request.success)
    return { status: 'invalid_request' as const, error: request.error.message };
  const rejection = definition.rejects?.(request.data, parent);
  if (rejection) return rejection;
  return {
    status: 'ok' as const,
    input: request.data,
    base: {
      investigationId: request.data.investigationId,
      parentInvestigationId: parent.record.investigationId,
      kind: definition.kind,
      month: parent.record.month,
      permittedCustomerIds: parent.record.permittedCustomerIds,
    },
  };
}

function planOf(
  investigationId: string,
  { steps, maximumToolCalls }: { steps: unknown; maximumToolCalls: number },
) {
  return { investigationId, steps, maximumToolCalls };
}

function recordOf<Result>(
  schema: { parse(record: unknown): Result },
  base: object,
  { status, evidence, roles, fields, warnings }: InvestigationOutcome,
): Result {
  return schema.parse({
    ...base,
    ...fields,
    status,
    evidenceIds: evidence.map((item) => item.evidenceId),
    ...(roles ? { evidenceRoles: roles } : {}),
    warnings,
  });
}

/**
 * Names the evidence of a two-month comparison. The metric tools return the
 * previous query, the current query, then the calculation; answers verify it.
 */
export function comparisonRoles(
  evidence: readonly InvestigationEvidence[],
): ComparisonEvidenceRoles | undefined {
  const [previous, current, calculation] = evidence;
  return previous && current && calculation
    ? {
        previous: previous.evidenceId,
        current: current.evidenceId,
        calculation: calculation.evidenceId,
      }
    : undefined;
}

/** Whether a document dates from the investigated month or the one before. */
export function isFromPeriod(
  { observedAt }: InvestigationEvidence,
  month: string,
): boolean {
  return (
    observedAt >= `${previousMonthOf(month)}T00:00:00.000Z` &&
    observedAt < `${nextMonthOf(month)}T00:00:00.000Z`
  );
}

export function isUsable<T>(
  result: ToolResult<T>,
): result is ToolResult<T> & { value: T } {
  return (
    result.status === 'ok' &&
    result.value !== undefined &&
    result.evidence.every((evidence) => evidence.integrity !== 'invalid')
  );
}

function deepFreeze(value: object): void {
  Object.freeze(value);
  for (const child of Object.values(value))
    if (typeof child === 'object' && child !== null)
      deepFreeze(child as object);
}
