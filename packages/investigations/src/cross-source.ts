import {
  investigationEvidenceSchema,
  crossSourceRequestSchema,
  crossSourceRecordSchema,
  modelPlanSchema,
  modelSynthesisSchema,
  operationalSnapshotSchema,
  mrrDeclineRecordSchema,
  customerFollowUpRecordSchema,
  type CrossSourceRecord,
  type CrossSourcePlan,
  type OperationalSource,
} from '@executive-bi/schemas';
import {
  compareCustomerUsage,
  type OperationalRepository,
} from '@executive-bi/operations';
import type { InvestigationModel } from '@executive-bi/ai';
import type {
  InvestigationEvidence,
  InvestigationStore,
  StoredRecord,
} from './index.js';
import { synthesizeMrrDeclineAnswer } from './answer.js';
import { synthesizeCustomerFollowUpAnswer } from './customer-answer.js';
import { createHash, randomBytes } from 'node:crypto';
import type { KnowledgeViewer, StepFailureReporter } from './index.js';

export interface CrossSourceDependencies {
  repository: OperationalRepository;
  model?: InvestigationModel;
  searchKnowledge?: (
    input: unknown,
    viewer: KnowledgeViewer,
  ) => Promise<{
    status: string;
    hits: readonly { evidence: InvestigationEvidence; documentId?: string }[];
    warnings: readonly string[];
  }>;
}
export function retainedLosses(
  record: StoredRecord,
  evidence: readonly InvestigationEvidence[],
): string[] | undefined {
  if (record.kind === 'mrr_decline') {
    return synthesizeMrrDeclineAnswer(record, evidence).status === 'ok'
      ? [...record.driverCustomerIds]
      : undefined;
  }
  if (record.kind === 'mrr_customer_follow_up') {
    const result = synthesizeCustomerFollowUpAnswer(record, evidence);
    return result.status === 'ok'
      ? result.answer.contributions.largestLosses.map((row) => row.customerId)
      : undefined;
  }
  return undefined;
}
async function bounded<T>(
  call: (signal: AbortSignal) => Promise<T>,
  deadline: number,
): Promise<T> {
  if (Date.now() >= deadline) throw new Error('Deadline');
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      call(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => {
            controller.abort();
            reject(new Error('Deadline'));
          },
          Math.max(1, deadline - Date.now()),
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    controller.abort();
  }
}
export async function runCrossSource(
  parent: StoredRecord,
  parentEvidence: readonly InvestigationEvidence[],
  input: unknown,
  store: InvestigationStore,
  dependencies?: CrossSourceDependencies,
  viewer?: KnowledgeViewer,
  onStepFailure?: StepFailureReporter,
) {
  const request = crossSourceRequestSchema.safeParse(input);
  if (!request.success)
    return {
      status: 'invalid_request' as const,
      error:
        'Choose a supported cross-source follow-up; changed scope requires a new investigation.',
    };
  const ids = retainedLosses(parent, parentEvidence);
  if (!ids) return { status: 'invalid_parent' as const };
  const started = Date.now(),
    deadline = started + 30000;
  const warnings: string[] = [];
  let sources: OperationalSource[] = request.data.question.includes('pricing')
    ? ['crm']
    : request.data.question.includes('support escalations')
      ? ['support', 'usage']
      : ['crm', 'support', 'usage'];
  let planner: CrossSourcePlan['planner'] = 'deterministic';
  if (dependencies?.model) {
    try {
      const proposal = modelPlanSchema.parse(
        await bounded(
          (signal) =>
            dependencies.model!.complete(
              'plan',
              {
                question: request.data.question,
                month: parent.month,
                customerIds: ids,
                approvedTools: sources,
              },
              signal,
            ),
          deadline,
        ),
      );
      if (proposal.tools.some((source) => !sources.includes(source)))
        throw new Error('Unsupported source');
      sources = proposal.tools;
      planner = 'model';
    } catch (error) {
      onStepFailure?.('model_plan', error);
      sources = [];
      planner = 'unavailable';
      warnings.push('model_plan_unavailable');
    }
  }
  for (const source of ['crm', 'support', 'usage'] as const)
    if (!sources.includes(source)) warnings.push(`${source}_not_requested`);
  const plan: CrossSourcePlan = {
    investigationId: request.data.investigationId,
    steps: sources,
    maximumToolCalls: 4,
    deadlineMs: 30000,
    planner,
  };
  const accessToken = randomBytes(32).toString('base64url');
  if (
    !(await store.reserve(
      plan,
      createHash('sha256').update(accessToken).digest('hex'),
    ))
  )
    return { status: 'conflict' as const };
  // A self-contained parent snapshot preserves original IDs and all calculation input links.
  const now = new Date().toISOString();
  const evidence: InvestigationEvidence[] = [
    {
      evidenceId: 'cross_parent',
      type: 'calculation',
      source: 'cross_source_parent_snapshot',
      sourceRef: parent.investigationId,
      observedAt: parent.month,
      retrievedAt: now,
      freshness: now,
      integrity: 'valid',
      scope: { month: parent.month, customerIds: ids },
      content: {
        record: structuredClone(parent),
        evidence: structuredClone(parentEvidence),
      },
    },
  ];
  if (!ids.length) warnings.push('no_customer_loss_drivers');
  for (const source of sources) {
    if (!ids.length) break;
    try {
      if (!dependencies) throw new Error('Source unavailable');
      const result = await bounded(
        () =>
          dependencies.repository.read({
            month: parent.month,
            customerIds: ids,
            source,
          }),
        deadline,
      );
      if (result.status !== 'ok') throw new Error('Source unavailable');
      const rows = operationalSnapshotSchema.parse({
        label: 'synthetic',
        coverage: [],
        rows: result.rows,
      }).rows;
      const previous = new Date(`${parent.month}T00:00:00Z`);
      previous.setUTCMonth(previous.getUTCMonth() - 1);
      const previousMonth = previous.toISOString().slice(0, 10);
      if (
        rows.some(
          (row) =>
            row.source !== source ||
            !ids.includes(row.customerId) ||
            row.month < previousMonth ||
            row.month > parent.month,
        )
      )
        throw new Error('Scope violation');
      const missing = result.missingCustomerIds;
      const stale = result.staleCustomerIds;
      if (missing.length) warnings.push(`${source}_coverage_missing`);
      if (stale.length) warnings.push(`${source}_coverage_stale`);
      if (result.sourceStatus !== 'complete')
        warnings.push(`${source}_source_${result.sourceStatus}`);
      evidence.push({
        evidenceId: `ops_${source}`,
        type: 'metric_query',
        source: 'synthetic_operational_records',
        sourceRef: result.queryId,
        observedAt: parent.month,
        retrievedAt: now,
        freshness: result.freshness,
        integrity:
          stale.length || result.sourceStatus !== 'complete'
            ? 'warning'
            : 'valid',
        scope: {
          month: parent.month,
          previousMonth,
          customerIds: ids,
          source,
          sourceStatus: result.sourceStatus,
        },
        content: {
          rows,
          missingCustomerIds: missing,
          staleCustomerIds: stale,
          confirmedAbsentCustomerIds: result.confirmedAbsentCustomerIds,
          ...(source === 'usage'
            ? {
                usageComparisons: compareCustomerUsage(rows, ids, parent.month),
                formula:
                  'activeUserChange = currentActiveUsers - previousActiveUsers; null when either observation is missing',
              }
            : {}),
        },
      });
    } catch (error) {
      onStepFailure?.(`read_${source}`, error);
      warnings.push(`${source}_unavailable`);
    }
  }
  if (ids.length && sources.includes('crm') && dependencies?.searchKnowledge) {
    try {
      const result = await bounded(
        () =>
          dependencies.searchKnowledge!(
            {
              query: 'pricing budget cancellation',
              customerIds: ids,
              limit: 5,
            },
            viewer ?? {
              role: 'restricted',
              customerIds: parent.permittedCustomerIds,
            },
          ),
        deadline,
      );
      if (result.status !== 'ok') throw new Error('Knowledge unavailable');
      const previous = new Date(`${parent.month}T00:00:00Z`);
      previous.setUTCMonth(previous.getUTCMonth() - 1);
      const next = new Date(`${parent.month}T00:00:00Z`);
      next.setUTCMonth(next.getUTCMonth() + 1);
      const hits = result.hits.filter(
        (hit) =>
          hit.documentId &&
          hit.evidence.type === 'document_chunk' &&
          hit.evidence.integrity === 'valid' &&
          hit.evidence.observedAt >= previous.toISOString() &&
          hit.evidence.observedAt < next.toISOString() &&
          JSON.stringify(hit.evidence.scope.customerIds) ===
            JSON.stringify(ids),
      );
      evidence.push(
        ...hits.map((hit, index) => ({
          ...hit.evidence,
          evidenceId: `cross_doc_${index}`,
          content: { ...hit.evidence.content, documentId: hit.documentId },
        })),
      );
      if (!hits.length) warnings.push('document_context_missing');
    } catch (error) {
      onStepFailure?.('search_company_knowledge', error);
      warnings.push('document_context_unavailable');
    }
  }

  let hypotheses: CrossSourceRecord['hypotheses'] = [];
  let modelStatus: CrossSourceRecord['modelStatus'] = dependencies?.model
    ? 'unavailable'
    : 'disabled';
  if (dependencies?.model && planner === 'model') {
    try {
      const proposal = modelSynthesisSchema.parse(
        await bounded(
          (signal) =>
            dependencies.model!.complete(
              'synthesis',
              {
                question: request.data.question,
                evidence: evidence.filter(
                  (item) => item.evidenceId !== 'cross_parent',
                ),
                customerIds: ids,
              },
              signal,
            ),
          deadline,
        ),
      );
      hypotheses = proposal.hypotheses.filter((hypothesis) => {
        const reason = hypothesisRejection(hypothesis, evidence);
        if (reason)
          warnings.push(`Rejected ${hypothesis.kind} hypothesis: ${reason}.`);
        return reason === undefined;
      });
      if (proposal.hypotheses.length > 0 && hypotheses.length === 0)
        throw new Error('No supported hypotheses');
      if (hypotheses.length < proposal.hypotheses.length)
        warnings.push(
          'Model synthesis is partial; only validated hypotheses are shown.',
        );
      modelStatus = 'completed';
    } catch (error) {
      onStepFailure?.('model_synthesis', error);
      warnings.push('model_synthesis_unavailable');
    }
  }
  warnings.push(
    'Operational records and documents show reported context and correlations, not established causes.',
  );
  if (
    evidence.some(
      (item) =>
        item.content.rows &&
        JSON.stringify(item.content.rows).includes('budget_frozen'),
    )
  )
    warnings.push(
      'CRM budget-freeze reason may conflict with a pricing explanation; review the retained document context.',
    );
  const record: CrossSourceRecord = {
    investigationId: plan.investigationId,
    parentInvestigationId: parent.investigationId,
    kind: 'mrr_cross_source',
    month: parent.month,
    permittedCustomerIds: [...parent.permittedCustomerIds],
    customerIds: ids,
    plan,
    status: planner === 'unavailable' ? 'blocked' : 'completed',
    evidenceIds: evidence.map((item) => item.evidenceId),
    warnings,
    question: request.data.question,
    hypotheses,
    modelStatus,
    elapsedMs: Date.now() - started,
  };
  crossSourceRecordSchema.parse(record);
  await store.finalize(record.investigationId, record, evidence);
  return { status: record.status, record, accessToken, warnings };
}
function validHypotheses(
  hypotheses: CrossSourceRecord['hypotheses'],
  evidence: readonly InvestigationEvidence[],
): boolean {
  return hypotheses.every(
    (hypothesis) => hypothesisRejection(hypothesis, evidence) === undefined,
  );
}
function hypothesisRejection(
  h: CrossSourceRecord['hypotheses'][number],
  evidence: readonly InvestigationEvidence[],
): string | undefined {
  const byId = new Map(evidence.map((item) => [item.evidenceId, item]));
  const references = [
    ...h.supportingEvidenceIds,
    ...h.contradictoryEvidenceIds,
  ];
  if (references.some((id) => !byId.has(id) || id === 'cross_parent'))
    return 'cited evidence is unavailable or disallowed';
  if (references.some((id) => byId.get(id)!.integrity !== 'valid'))
    return 'cited evidence is stale, incomplete or invalid';
  const required = h.kind === 'pricing' ? 'crm' : h.kind;
  const supported = h.supportingEvidenceIds.some((id) => {
    const item = byId.get(id)!;
    if (item.scope.source !== required || !Array.isArray(item.content.rows))
      return false;
    const rows = operationalSnapshotSchema.safeParse({
      label: 'synthetic',
      coverage: [],
      rows: item.content.rows,
    });
    if (!rows.success) return false;
    if (h.kind === 'pricing')
      return rows.data.rows.some((row) => row.category === 'pricing_objection');
    if (h.kind === 'support')
      return rows.data.rows.some((row) => row.category === 'escalation');
    return rows.data.rows.some(
      (row) =>
        row.month === item.scope.month &&
        rows.data.rows.some(
          (prior) =>
            prior.customerId === row.customerId &&
            prior.month === item.scope.previousMonth &&
            row.activeUsers !== null &&
            prior.activeUsers !== null &&
            row.activeUsers < prior.activeUsers,
        ),
    );
  });
  return supported ? undefined : 'matching operational facts do not support it';
}

export function readCrossSourceAnswer(
  record: CrossSourceRecord,
  evidence: readonly InvestigationEvidence[],
) {
  const unavailable = {
    status: 'answer_unavailable' as const,
    error: 'Retained cross-source evidence is unavailable.',
  };
  if (
    !crossSourceRecordSchema.safeParse(record).success ||
    !investigationEvidenceSchema.array().safeParse(evidence).success ||
    record.status !== 'completed' ||
    evidence.length !== record.evidenceIds.length ||
    new Set(record.evidenceIds).size !== evidence.length ||
    !evidence.every((item, i) => item.evidenceId === record.evidenceIds[i])
  )
    return unavailable;
  const snapshot = evidence.find((item) => item.evidenceId === 'cross_parent');
  const parentSchema =
    snapshot?.content.record &&
    typeof snapshot.content.record === 'object' &&
    'kind' in snapshot.content.record &&
    snapshot.content.record.kind === 'mrr_decline'
      ? mrrDeclineRecordSchema
      : customerFollowUpRecordSchema;
  const parent = parentSchema.safeParse(snapshot?.content.record);
  if (
    !parent.success ||
    parent.data.investigationId !== record.parentInvestigationId ||
    parent.data.month !== record.month ||
    JSON.stringify(parent.data.permittedCustomerIds) !==
      JSON.stringify(record.permittedCustomerIds) ||
    !Array.isArray(snapshot?.content.evidence)
  )
    return unavailable;
  const losses = retainedLosses(
    parent.data,
    snapshot.content.evidence as InvestigationEvidence[],
  );
  if (
    !losses ||
    JSON.stringify(losses) !== JSON.stringify(record.customerIds) ||
    !validHypotheses(record.hypotheses, evidence)
  )
    return unavailable;
  const operational = evidence.filter(
    (item) => item.source === 'synthetic_operational_records',
  );
  const previous = new Date(`${record.month}T00:00:00Z`);
  previous.setUTCMonth(previous.getUTCMonth() - 1);
  const previousMonth = previous.toISOString().slice(0, 10);
  for (const item of operational) {
    const rows = operationalSnapshotSchema.safeParse({
      label: 'synthetic',
      coverage: [],
      rows: item.content.rows,
    });
    if (
      !rows.success ||
      item.type !== 'metric_query' ||
      item.integrity === 'invalid' ||
      !record.plan.steps.includes(item.scope.source as OperationalSource) ||
      item.evidenceId !== `ops_${String(item.scope.source)}` ||
      item.scope.month !== record.month ||
      item.scope.previousMonth !== previousMonth ||
      JSON.stringify(item.scope.customerIds) !==
        JSON.stringify(record.customerIds) ||
      rows.data.rows.some(
        (row) =>
          !record.customerIds.includes(row.customerId) ||
          row.source !== item.scope.source ||
          row.month < previousMonth ||
          row.month > record.month,
      )
    )
      return unavailable;
    const sourceStatus = item.scope.sourceStatus;
    if (
      !['complete', 'incomplete', 'unavailable', 'stale'].includes(
        String(sourceStatus),
      )
    )
      return unavailable;
    const expectedMissing =
      sourceStatus !== 'complete'
        ? record.customerIds
        : item.scope.source === 'usage'
          ? record.customerIds.filter(
              (id) =>
                !rows.data.rows.some(
                  (row) => row.customerId === id && row.month === record.month,
                ) ||
                !rows.data.rows.some(
                  (row) => row.customerId === id && row.month === previousMonth,
                ),
            )
          : [];
    const expectedAbsent =
      sourceStatus === 'complete' && item.scope.source !== 'usage'
        ? record.customerIds.filter(
            (id) => !rows.data.rows.some((row) => row.customerId === id),
          )
        : [];
    const expectedStale = record.customerIds.filter((id) =>
      rows.data.rows.some(
        (row) =>
          row.customerId === id && row.freshness < `${record.month}T00:00:00Z`,
      ),
    );
    if (
      JSON.stringify(item.content.missingCustomerIds) !==
        JSON.stringify(expectedMissing) ||
      JSON.stringify(item.content.confirmedAbsentCustomerIds) !==
        JSON.stringify(expectedAbsent) ||
      JSON.stringify(item.content.staleCustomerIds) !==
        JSON.stringify(expectedStale) ||
      (item.integrity === 'valid') !==
        (sourceStatus === 'complete' && expectedStale.length === 0)
    )
      return unavailable;
    if (item.scope.source === 'usage') {
      const expected = compareCustomerUsage(
        rows.data.rows,
        record.customerIds,
        record.month,
      );
      const actual = item.content.usageComparisons as
        Record<string, unknown>[] | undefined;
      if (
        !Array.isArray(actual) ||
        actual.length !== expected.length ||
        expected.some((value, index) => {
          const row = actual[index];
          return (
            !row ||
            typeof row !== 'object' ||
            Object.keys(row).length !== Object.keys(value).length ||
            Object.entries(value).some(([key, field]) => row[key] !== field)
          );
        })
      )
        return unavailable;
    }
  }
  if (
    evidence
      .filter((item) => item.type === 'document_chunk')
      .some(
        (item) =>
          JSON.stringify(item.scope.customerIds) !==
            JSON.stringify(record.customerIds) ||
          item.integrity !== 'valid' ||
          typeof item.content.excerpt !== 'string' ||
          typeof item.content.documentId !== 'string',
      )
  )
    return unavailable;
  return {
    status: 'ok' as const,
    answer: {
      record,
      evidence,
      operationalEvidenceIds: operational.map((item) => item.evidenceId),
      parentEvidence: snapshot.content.evidence,
    },
  };
}
