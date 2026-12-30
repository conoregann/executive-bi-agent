import {
  investigationEvidenceSchema,
  crossSourceRequestSchema,
  crossSourceRecordSchema,
  modelPlanSchema,
  modelSynthesisSchema,
  operationalSnapshotSchema,
  previousMonthOf,
  type CrossSourceRecord,
  type CrossSourcePlan,
  type InvestigationEvidence,
  type ModelReview,
  type OperationalSource,
} from '@executive-bi/schemas';
import {
  compareCustomerUsage,
  type OperationalRepository,
} from '@executive-bi/operations';
import type { InvestigationModel } from '@executive-bi/ai';
import {
  isFromPeriod,
  type InvestigationSource,
  type PlannedFollowUpDefinition,
  type ToolResult,
} from './engine.js';
import type { KnowledgeViewer } from './index.js';
import { synthesizeMrrDeclineAnswer } from './mrr.js';
import { synthesizeCustomerFollowUpAnswer } from './customer.js';

type Rejection = NonNullable<
  NonNullable<ModelReview['synthesis']>['hypotheses'][number]['rejection']
>;
const REJECTIONS: Record<Rejection, string> = {
  evidence_unavailable: 'cited evidence is unavailable or disallowed',
  evidence_unreliable: 'cited evidence is stale, incomplete or invalid',
  facts_do_not_match: 'matching operational facts do not support it',
  after_cancellation:
    'the only matching records are dated after the customer cancelled',
};

type CrossSourceRequest = {
  investigationId: string;
  question: CrossSourceRecord['question'];
};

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
export function retainedLosses({
  record,
  evidence,
  parent,
}: InvestigationSource): string[] | undefined {
  if (record.kind === 'mrr_decline') {
    return synthesizeMrrDeclineAnswer(record, evidence).status === 'ok'
      ? [...record.driverCustomerIds]
      : undefined;
  }
  if (record.kind === 'mrr_customer_follow_up') {
    const result = synthesizeCustomerFollowUpAnswer(record, evidence, parent);
    return result.status === 'ok'
      ? result.answer.contributions.largestLosses.map((row) => row.customerId)
      : undefined;
  }
  return undefined;
}
/** Runs a call until a time, then aborts it and fails. */
export async function bounded<T>(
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
const DEADLINE_MS = 30_000;
/** Half the deadline, so a silent model leaves time to read the sources. */
const PLANNING_MS = 15_000;

/**
 * Adds operational context to the customers behind an MRR loss. A model may
 * choose among the approved sources and propose hypotheses; the application
 * reads the sources and keeps only hypotheses that the evidence supports. When
 * the choice fails, every approved source is read, as without a model.
 */
export function crossSourceFollowUp(
  dependencies: CrossSourceDependencies | undefined,
  viewer: KnowledgeViewer,
): PlannedFollowUpDefinition<CrossSourceRequest, CrossSourceRecord> {
  return {
    kind: 'mrr_cross_source',
    acceptsParent: (parent) => retainedLosses(parent) !== undefined,
    request: {
      safeParse(input) {
        const request = crossSourceRequestSchema.safeParse(input);
        return request.success
          ? request
          : {
              success: false,
              error: {
                message:
                  'Choose a supported cross-source follow-up; changed scope requires a new investigation.',
              },
            };
      },
    },
    record: crossSourceRecordSchema,
    async prepare({ runStep }, parent, { question }) {
      const { month } = parent.record;
      const ids = retainedLosses(parent) ?? [];
      const started = Date.now();
      const deadline = started + DEADLINE_MS;
      const model = dependencies?.model;
      const warnings: string[] = [];
      let sources: OperationalSource[] = question.includes('pricing')
        ? ['crm']
        : question.includes('support escalations')
          ? ['support', 'usage']
          : ['crm', 'support', 'usage'];
      let planner: CrossSourcePlan['planner'] = 'deterministic';
      const review: ModelReview = { plan: { rejection: 'no_reply' } };
      if (model) {
        const approvedTools = sources;
        const proposal = await runStep(
          'model_plan',
          async () => {
            const reply = await bounded(
              (signal) =>
                model.complete(
                  'plan',
                  { question, month, customerIds: ids, approvedTools },
                  signal,
                ),
              started + PLANNING_MS,
            );
            review.plan = { rejection: 'malformed' };
            const { tools } = modelPlanSchema.parse(reply);
            review.plan = { proposed: tools };
            if (tools.some((source) => !approvedTools.includes(source))) {
              review.plan.rejection = 'not_approved';
              throw new Error('Unsupported source');
            }
            return { status: 'ok', value: tools, evidence: [], warnings: [] };
          },
          'model_plan_unavailable',
        );
        sources = proposal.value ?? approvedTools;
        planner = proposal.value ? 'model' : 'unavailable';
        warnings.push(...proposal.warnings);
      }
      for (const source of ['crm', 'support', 'usage'] as const)
        if (!sources.includes(source)) warnings.push(`${source}_not_requested`);

      return {
        plan: {
          steps: sources,
          maximumToolCalls: 4,
          deadlineMs: 30000,
          planner,
        },
        async run() {
          const now = new Date().toISOString();
          const evidence: InvestigationEvidence[] = [];
          const collect = (result: ToolResult<unknown>) => {
            evidence.push(...result.evidence);
            warnings.push(...result.warnings);
          };
          if (!ids.length) warnings.push('no_customer_loss_drivers');
          for (const source of ids.length ? sources : [])
            collect(
              await runStep(
                `read_${source}`,
                () =>
                  readSource(dependencies, source, month, ids, now, deadline),
                `${source}_unavailable`,
              ),
            );
          const search = dependencies?.searchKnowledge;
          if (ids.length && sources.includes('crm') && search)
            collect(
              await runStep(
                'search_company_knowledge',
                () => readDocuments(search, viewer, month, ids, deadline),
                'document_context_unavailable',
              ),
            );

          let hypotheses: CrossSourceRecord['hypotheses'] = [];
          let modelStatus: CrossSourceRecord['modelStatus'] = model
            ? 'unavailable'
            : 'disabled';
          if (model && planner === 'model') {
            review.synthesis = { rejection: 'no_reply', hypotheses: [] };
            const synthesis = await runStep(
              'model_synthesis',
              async () => {
                const reply = await bounded(
                  (signal) =>
                    model.complete(
                      'synthesis',
                      {
                        question,
                        evidence,
                        customerIds: ids,
                      },
                      signal,
                    ),
                  deadline,
                );
                review.synthesis = { rejection: 'malformed', hypotheses: [] };
                const proposal = modelSynthesisSchema.parse(reply);
                // Kept even when no hypothesis survives and the step fails.
                review.synthesis = { hypotheses: [] };
                const left = cancellations(parent);
                const supported: CrossSourceRecord['hypotheses'] = [];
                for (const hypothesis of proposal.hypotheses) {
                  const rejection = hypothesisRejection(
                    hypothesis,
                    evidence,
                    left,
                  );
                  review.synthesis.hypotheses.push({
                    ...hypothesis,
                    ...(rejection ? { rejection } : {}),
                  });
                  if (rejection)
                    warnings.push(
                      `Rejected ${hypothesis.kind} hypothesis: ${REJECTIONS[rejection]}.`,
                    );
                  else
                    supported.push(withConflicts(hypothesis, evidence, left));
                }
                if (proposal.hypotheses.length > 0 && supported.length === 0)
                  throw new Error('No supported hypotheses');
                return {
                  status: 'ok',
                  value: supported,
                  evidence: [],
                  warnings:
                    supported.length < proposal.hypotheses.length
                      ? [
                          'Model synthesis is partial; only validated hypotheses are shown.',
                        ]
                      : [],
                };
              },
              'model_synthesis_unavailable',
            );
            collect(synthesis);
            if (synthesis.value) {
              hypotheses = synthesis.value;
              modelStatus = 'completed';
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
          return {
            status: 'completed',
            evidence,
            fields: {
              customerIds: ids,
              question,
              hypotheses,
              modelStatus,
              ...(model ? { modelReview: review } : {}),
              elapsedMs: Date.now() - started,
            },
            warnings,
          };
        },
      };
    },
  };
}

async function readSource(
  dependencies: CrossSourceDependencies | undefined,
  source: OperationalSource,
  month: string,
  ids: string[],
  now: string,
  deadline: number,
): Promise<ToolResult<never>> {
  if (!dependencies) throw new Error('Source unavailable');
  const result = await bounded(
    () => dependencies.repository.read({ month, customerIds: ids, source }),
    deadline,
  );
  if (result.status !== 'ok') throw new Error('Source unavailable');
  const rows = operationalSnapshotSchema.parse({
    label: 'synthetic',
    coverage: [],
    rows: result.rows,
  }).rows;
  const previousMonth = previousMonthOf(month);
  if (
    rows.some(
      (row) =>
        row.source !== source ||
        !ids.includes(row.customerId) ||
        row.month < previousMonth ||
        row.month > month,
    )
  )
    throw new Error('Scope violation');
  const missing = result.missingCustomerIds;
  const stale = result.staleCustomerIds;
  return {
    status: 'ok',
    warnings: [
      ...(missing.length ? [`${source}_coverage_missing`] : []),
      ...(stale.length ? [`${source}_coverage_stale`] : []),
      ...(result.sourceStatus !== 'complete'
        ? [`${source}_source_${result.sourceStatus}`]
        : []),
    ],
    evidence: [
      {
        evidenceId: `ops_${source}`,
        type: 'metric_query',
        source: 'synthetic_operational_records',
        sourceRef: result.queryId,
        observedAt: month,
        retrievedAt: now,
        freshness: result.freshness,
        integrity:
          stale.length || result.sourceStatus !== 'complete'
            ? 'warning'
            : 'valid',
        scope: {
          month,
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
                usageComparisons: compareCustomerUsage(rows, ids, month),
                formula:
                  'activeUserChange = currentActiveUsers - previousActiveUsers; null when either observation is missing',
              }
            : {}),
        },
      },
    ],
  };
}

async function readDocuments(
  search: NonNullable<CrossSourceDependencies['searchKnowledge']>,
  viewer: KnowledgeViewer,
  month: string,
  ids: string[],
  deadline: number,
): Promise<ToolResult<never>> {
  const result = await bounded(
    () =>
      search(
        { query: 'pricing budget cancellation', customerIds: ids, limit: 5 },
        viewer,
      ),
    deadline,
  );
  if (result.status !== 'ok') throw new Error('Knowledge unavailable');
  const hits = result.hits.filter(
    (hit) =>
      hit.documentId &&
      hit.evidence.type === 'document_chunk' &&
      hit.evidence.integrity === 'valid' &&
      isFromPeriod(hit.evidence, month) &&
      JSON.stringify(hit.evidence.scope.customerIds) === JSON.stringify(ids),
  );
  return {
    status: 'ok',
    warnings: hits.length ? [] : ['document_context_missing'],
    evidence: hits.map((hit, index) => ({
      ...hit.evidence,
      evidenceId: `cross_doc_${index}`,
      content: { ...hit.evidence.content, documentId: hit.documentId },
    })),
  };
}

/** When each customer that left did so, from the metric evidence of the path. */
function cancellations(
  source: InvestigationSource | undefined,
): ReadonlyMap<string, string> {
  const left = new Map<string, string>();
  for (let item = source; item; item = item.parent)
    for (const { scope, content } of item.evidence) {
      if (
        scope.metric !== 'customer_mrr_movement' ||
        !Array.isArray(content.records)
      )
        continue;
      const rows = (content.records as Record<string, unknown>[]).filter(
        ({ month }) => month === item.record.month,
      );
      const staying = new Set(
        rows.flatMap((row) => (row.cancelledAt ? [] : [row.customerId])),
      );
      for (const { customerId, cancelledAt } of rows) {
        const id = String(customerId);
        const date = String(cancelledAt);
        // The customer left when its last subscription ended.
        if (!staying.has(customerId) && date > (left.get(id) ?? ''))
          left.set(id, date);
      }
    }
  return left;
}

const operationalRows = (item: InvestigationEvidence) => {
  const parsed = operationalSnapshotSchema.safeParse({
    label: 'synthetic',
    coverage: [],
    rows: item.content.rows,
  });
  return parsed.success ? parsed.data.rows : [];
};

/** The reason for a loss that a CRM or support record reports, if any. */
const REPORTED_REASONS: Record<string, string> = {
  pricing_objection: 'pricing',
  budget_frozen: 'budget',
  escalation: 'support',
};

/** Adds the records that report another reason, which the model may leave out. */
function withConflicts(
  hypothesis: CrossSourceRecord['hypotheses'][number],
  evidence: readonly InvestigationEvidence[],
  left: ReadonlyMap<string, string>,
): CrossSourceRecord['hypotheses'][number] {
  const conflicts = evidence.filter(
    (item) =>
      item.integrity === 'valid' &&
      operationalRows(item).some((row) => {
        const reason = REPORTED_REASONS[row.category];
        return (
          reason !== undefined &&
          reason !== hypothesis.kind &&
          !isAfterCancellation(row, left)
        );
      }),
  );
  return {
    ...hypothesis,
    contradictoryEvidenceIds: [
      ...new Set([
        ...hypothesis.contradictoryEvidenceIds,
        ...conflicts.map((item) => item.evidenceId),
      ]),
    ],
  };
}

const isAfterCancellation = (
  row: { customerId: string; observedAt: string },
  left: ReadonlyMap<string, string>,
) => {
  const date = left.get(row.customerId);
  return date !== undefined && Date.parse(row.observedAt) > Date.parse(date);
};

/** Whether the hypotheses shown are the ones the review says were accepted. */
function matchesReview(
  { hypotheses, modelReview }: CrossSourceRecord,
  evidence: readonly InvestigationEvidence[],
  left: ReadonlyMap<string, string>,
) {
  if (!modelReview) return true;
  const accepted = (modelReview.synthesis?.hypotheses ?? [])
    .filter(({ rejection }) => rejection === undefined)
    .map((hypothesis) => withConflicts(hypothesis, evidence, left));
  const identify = (items: CrossSourceRecord['hypotheses']) =>
    JSON.stringify(
      items.map((item) => [
        item.kind,
        item.supportingEvidenceIds,
        item.contradictoryEvidenceIds,
      ]),
    );
  return identify(accepted) === identify(hypotheses);
}
function hypothesisRejection(
  h: CrossSourceRecord['hypotheses'][number],
  evidence: readonly InvestigationEvidence[],
  left: ReadonlyMap<string, string>,
): Rejection | undefined {
  const byId = new Map(evidence.map((item) => [item.evidenceId, item]));
  const references = [
    ...h.supportingEvidenceIds,
    ...h.contradictoryEvidenceIds,
  ];
  if (references.some((id) => !byId.has(id))) return 'evidence_unavailable';
  if (references.some((id) => byId.get(id)!.integrity !== 'valid'))
    return 'evidence_unreliable';
  const required = h.kind === 'pricing' ? 'crm' : h.kind;
  const matching = h.supportingEvidenceIds.flatMap((id) => {
    const item = byId.get(id)!;
    if (item.scope.source !== required) return [];
    const rows = operationalRows(item);
    if (h.kind !== 'usage')
      return rows.filter((row) => REPORTED_REASONS[row.category] === h.kind);
    return rows.filter(
      (row) =>
        row.month === item.scope.month &&
        rows.some(
          (prior) =>
            prior.customerId === row.customerId &&
            prior.month === item.scope.previousMonth &&
            row.activeUsers !== null &&
            prior.activeUsers !== null &&
            row.activeUsers < prior.activeUsers,
        ),
    );
  });
  if (matching.length === 0) return 'facts_do_not_match';
  return matching.every((row) => isAfterCancellation(row, left))
    ? 'after_cancellation'
    : undefined;
}

export function readCrossSourceAnswer(
  record: CrossSourceRecord,
  evidence: readonly InvestigationEvidence[],
  parent: InvestigationSource | undefined,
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
  if (
    parent?.record.status !== 'completed' ||
    parent.record.investigationId !== record.parentInvestigationId ||
    parent.record.month !== record.month ||
    JSON.stringify(parent.record.permittedCustomerIds) !==
      JSON.stringify(record.permittedCustomerIds)
  )
    return unavailable;
  const losses = retainedLosses(parent);
  const left = cancellations(parent);
  if (
    !losses ||
    JSON.stringify(losses) !== JSON.stringify(record.customerIds) ||
    record.hypotheses.some((item) =>
      hypothesisRejection(item, evidence, left),
    ) ||
    !matchesReview(record, evidence, left)
  )
    return unavailable;
  const operational = evidence.filter(
    (item) => item.source === 'synthetic_operational_records',
  );
  const previousMonth = previousMonthOf(record.month);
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
      parentEvidence: parent.evidence,
    },
  };
}
