import { createHash, randomBytes } from 'node:crypto';
import type {
  ComparisonEvidenceRoles,
  InvestigationEvidence,
} from '@executive-bi/schemas';
import type {
  InvestigationStore,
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

type FollowUpRecord = Extract<StoredRecord, { parentInvestigationId: string }>;

/** What one follow-up adds to the engine. It holds no state. */
export interface FollowUpDefinition<
  Input extends { investigationId: string },
  Result extends FollowUpRecord,
> {
  kind: Result['kind'];
  /** Whether a completed investigation can be extended by this follow-up. */
  acceptsParent(
    record: StoredRecord,
    evidence: readonly InvestigationEvidence[],
  ): boolean;
  request: {
    safeParse(
      input: unknown,
    ):
      | { success: true; data: Input }
      | { success: false; error: { message: string } };
  };
  record: { parse(record: unknown): Result };
  steps: Result['plan']['steps'];
  maximumToolCalls: Result['plan']['maximumToolCalls'];
  run(
    tools: MrrDeclineTools,
    parent: StoredRecord,
    input: Input,
  ): Promise<ToolResult<unknown>>;
  /** Rebuilds the answer. A result it rejects is stored as blocked. */
  answer(
    record: Result,
    evidence: readonly InvestigationEvidence[],
  ): { status: 'ok' | 'answer_unavailable' };
  blockedWarning: string;
}

/**
 * Runs every investigation the same way: reserve the plan, run its step,
 * reconcile the evidence, then store one immutable completed or blocked record.
 */
export class InvestigationEngine {
  constructor(
    private readonly tools: MrrDeclineTools,
    private readonly store: InvestigationStore,
    private readonly onStepFailure?: StepFailureReporter,
  ) {}

  /** The caller must already have checked access to the parent. */
  async followUp<
    Input extends { investigationId: string },
    Result extends FollowUpRecord,
  >(
    definition: FollowUpDefinition<Input, Result>,
    parent: {
      record: StoredRecord;
      evidence: readonly InvestigationEvidence[];
    },
    input: unknown,
  ) {
    if (
      parent.record.status !== 'completed' ||
      !definition.acceptsParent(parent.record, parent.evidence)
    )
      return { status: 'invalid_parent' as const };
    const request = definition.request.safeParse(input);
    if (!request.success)
      return {
        status: 'invalid_request' as const,
        error: request.error.message,
      };
    const { investigationId } = request.data;
    const base = {
      investigationId,
      parentInvestigationId: parent.record.investigationId,
      kind: definition.kind,
      month: parent.record.month,
      permittedCustomerIds: parent.record.permittedCustomerIds,
      plan: {
        investigationId,
        steps: definition.steps,
        maximumToolCalls: definition.maximumToolCalls,
      },
    };
    const accessToken = randomBytes(32).toString('base64url');
    if (
      !(await this.store.reserve(
        base.plan as Result['plan'],
        hashToken(accessToken),
      ))
    )
      return { status: 'conflict' as const };

    const result = await this.runStep(definition.steps.join(), () =>
      definition.run(this.tools, parent.record, request.data),
    );
    const evidence = [...result.evidence];
    const evidenceIds = evidence.map((item) => item.evidenceId);
    const evidenceRoles = comparisonRoles(evidence);
    const completed = definition.record.parse({
      ...base,
      status: 'completed',
      evidenceIds,
      ...(evidenceRoles ? { evidenceRoles } : {}),
      warnings: result.warnings,
    });
    const record =
      isUsable(result) && definition.answer(completed, evidence).status === 'ok'
        ? completed
        : definition.record.parse({
            ...base,
            status: 'blocked',
            evidenceIds,
            warnings: [...result.warnings, definition.blockedWarning],
          });
    deepFreeze(record);
    await this.store.finalize(investigationId, record, evidence);
    return {
      status: record.status,
      record,
      accessToken,
      warnings: record.warnings,
    };
  }

  /** A failing tool is reported and becomes unavailable data, never an answer. */
  async runStep<T>(
    step: string,
    call: () => Promise<ToolResult<T>>,
  ): Promise<ToolResult<T>> {
    try {
      return await call();
    } catch (error) {
      this.onStepFailure?.(step, error);
      return {
        status: 'data_unavailable',
        evidence: [],
        warnings: ['tool_execution_failed'],
      };
    }
  }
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

export function isUsable<T>(
  result: ToolResult<T>,
): result is ToolResult<T> & { value: T } {
  return (
    result.status === 'ok' &&
    result.value !== undefined &&
    result.evidence.every((evidence) => evidence.integrity !== 'invalid')
  );
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function deepFreeze(value: object): void {
  Object.freeze(value);
  for (const child of Object.values(value))
    if (typeof child === 'object' && child !== null)
      deepFreeze(child as object);
}
