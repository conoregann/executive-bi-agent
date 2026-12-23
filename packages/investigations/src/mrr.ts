import { createRetainedMrrWaterfall } from '@executive-bi/metrics';
import {
  formatEur,
  investigationAnswerSchema,
  mrrPlanChartSchema,
  mrrTrendSchema,
  investigationEvidenceSchema,
  mrrDeclineRecordSchema,
  mrrDeclineRequestSchema,
  previousMonthOf,
  type InvestigationAnswer,
  type InvestigationEvidence,
  type MrrEvidenceRoles,
} from '@executive-bi/schemas';
import {
  comparisonRoles,
  isFromPeriod,
  isUsable,
  type InvestigationDefinition,
  type ToolResult,
} from './engine.js';
import type {
  InvestigationRecord,
  MrrDeclineInvestigationRequest,
} from './index.js';

/**
 * Explains one month's MRR change. Metric evidence is required, so the run
 * stops at the first metric it cannot trust. The plan breakdown and company
 * knowledge only add limitations when they are missing.
 */
export const mrrDecline: InvestigationDefinition<
  MrrDeclineInvestigationRequest,
  InvestigationRecord
> = {
  kind: 'mrr_decline',
  request: mrrDeclineRequestSchema,
  record: mrrDeclineRecordSchema,
  steps: [
    'compare_mrr',
    'get_mrr_movement',
    'get_customer_mrr_movement',
    'breakdown_mrr_by_plan',
    'get_mrr_trend',
    'search_company_knowledge',
  ],
  maximumToolCalls: 6,
  async run({ tools, runStep }, { month, permittedCustomerIds = [] }, viewer) {
    const evidence: InvestigationEvidence[] = [];
    const warnings: string[] = [];
    const collect = <T>(result: ToolResult<T>) => {
      evidence.push(...result.evidence);
      warnings.push(...result.warnings);
      return result;
    };
    const block = (warning: string, { error }: ToolResult<unknown>) => ({
      status: 'blocked' as const,
      evidence,
      fields: { driverCustomerIds: [] },
      warnings: unique([...warnings, warning]),
      error,
    });
    const scope = {
      month,
      ...(permittedCustomerIds.length
        ? { filters: { customerIds: permittedCustomerIds } }
        : {}),
    };

    const comparison = collect(
      await runStep('compare_mrr', () => tools.compareMrr(scope)),
    );
    if (!isUsable(comparison))
      return block('mrr_comparison_unavailable', comparison);

    const movement = collect(
      await runStep('get_mrr_movement', () => tools.getMrrMovement(scope)),
    );
    if (!isUsable(movement) || !movement.value.reconciles)
      return block('mrr_movement_not_reconciled', movement);

    const customers = collect(
      await runStep('get_customer_mrr_movement', () =>
        tools.getCustomerMrrMovement({ ...scope, limit: 5 }),
      ),
    );
    if (!isUsable(customers))
      return block('customer_mrr_movement_unavailable', customers);
    const driverCustomerIds = customers.value.rows
      .filter((row) => row.mrrChangeEurCents < 0)
      .map((row) => row.customerId);

    const breakdown = collect(
      await runStep('breakdown_mrr_by_plan', () =>
        tools.breakdownMrr({ ...scope, groupBy: 'plan' }),
      ),
    );
    if (!isUsable(breakdown) || !breakdown.value.reconciles)
      warnings.push('mrr_breakdown_incomplete');

    const trend = collect(
      await runStep('get_mrr_trend', () => tools.getMrrTrend(scope)),
    );
    if (!isUsable(trend)) warnings.push('mrr_trend_unavailable');

    let documents: readonly InvestigationEvidence[] = [];
    if (driverCustomerIds.length) {
      const knowledge = collect(
        await runStep(
          'search_company_knowledge',
          async () => {
            const { hits, ...search } = await tools.searchCompanyKnowledge(
              {
                query: 'cancelled pricing payment support',
                customerIds: driverCustomerIds,
                limit: 5,
              },
              viewer,
            );
            return {
              ...search,
              evidence: hits
                .map((hit) => hit.evidence)
                .filter((item) => isFromPeriod(item, month)),
            };
          },
          'knowledge_search_unavailable',
        ),
      );
      documents = knowledge.evidence;
      if (knowledge.status !== 'ok')
        warnings.push('knowledge_search_unavailable');
    } else warnings.push('no_customer_loss_drivers');

    return {
      status: 'completed',
      evidence,
      roles: mrrRoles(
        comparison.evidence,
        movement.evidence,
        customers.evidence,
        breakdown.evidence,
        trend.evidence,
        documents,
      ),
      fields: { driverCustomerIds },
      warnings: unique(warnings),
    };
  },
};

/** Names the evidence behind each part of an MRR answer, by the tool it came from. */
function mrrRoles(
  comparison: readonly InvestigationEvidence[],
  movement: readonly InvestigationEvidence[],
  customers: readonly InvestigationEvidence[],
  breakdown: readonly InvestigationEvidence[],
  trend: readonly InvestigationEvidence[],
  documents: readonly InvestigationEvidence[],
): MrrEvidenceRoles | undefined {
  // Unlike the other tools, the MRR comparison returns the current query first.
  const [current, previous, change] = comparison;
  const reconciliation = comparisonRoles(movement);
  const [customerMovement] = customers;
  const [planBreakdown] = breakdown;
  const [monthlyTrend] = trend;
  if (!current || !previous || !change || !reconciliation || !customerMovement)
    return undefined;
  return {
    currentMrr: current.evidenceId,
    previousMrr: previous.evidenceId,
    change: change.evidenceId,
    movement: reconciliation.calculation,
    customerMovement: customerMovement.evidenceId,
    ...(planBreakdown ? { planBreakdown: planBreakdown.evidenceId } : {}),
    ...(monthlyTrend ? { trend: monthlyTrend.evidenceId } : {}),
    documents: documents.map((item) => item.evidenceId),
  };
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}

export type InvestigationAnswerResult =
  | { status: 'ok'; answer: InvestigationAnswer }
  | { status: 'answer_unavailable'; error: string };

/** Presents trusted values and source excerpts without calculating new metrics. */
export function synthesizeMrrDeclineAnswer(
  record: InvestigationRecord,
  evidence: readonly InvestigationEvidence[],
): InvestigationAnswerResult {
  const unavailable: InvestigationAnswerResult = {
    status: 'answer_unavailable',
    error: 'Required reconciled metric evidence is unavailable.',
  };
  const roles = record.evidenceRoles;
  if (
    !mrrDeclineRecordSchema.safeParse(record).success ||
    record.status !== 'completed' ||
    !roles
  )
    return unavailable;
  const parsed = investigationEvidenceSchema.array().safeParse(evidence);
  if (!parsed.success) return unavailable;
  const items = parsed.data;
  const byId = new Map(items.map((item) => [item.evidenceId, item]));
  if (
    byId.size !== items.length ||
    !sameIds(
      record.evidenceIds,
      items.map((item) => item.evidenceId),
    )
  )
    return unavailable;

  const previousMonth = previousMonthOf(record.month);
  const current = byId.get(roles.currentMrr);
  const previous = byId.get(roles.previousMrr);
  const calculation = byId.get(roles.change);
  const movement = byId.get(roles.movement);
  const customers = byId.get(roles.customerMovement);
  // A role only points at evidence; the evidence must still prove the claim.
  if (
    !current ||
    !previous ||
    !calculation ||
    !movement ||
    !customers ||
    !metricAt(current, record, record.month) ||
    !metricAt(previous, record, previousMonth) ||
    calculation.type !== 'calculation' ||
    calculation.integrity === 'invalid' ||
    calculation.content.absoluteChangeEurCents !==
      Number(current.content.mrrEurCents) -
        Number(previous.content.mrrEurCents) ||
    !references(calculation, current.evidenceId, previous.evidenceId) ||
    movement.type !== 'calculation' ||
    movement.integrity !== 'valid' ||
    movement.content.reconciles !== true ||
    movement.content.currentMonth !== record.month ||
    movement.content.previousMonth !== previousMonth ||
    movement.content.currentMrrEurCents !== current.content.mrrEurCents ||
    movement.content.priorMrrEurCents !== previous.content.mrrEurCents ||
    !referencesMetricScope(movement, byId, record) ||
    customers.type !== 'metric_query' ||
    customers.integrity !== 'valid' ||
    customers.scope.metric !== 'customer_mrr_movement' ||
    customers.scope.month !== record.month ||
    !sameFilters(customers, record) ||
    customers.content.currentMonth !== record.month ||
    customers.content.previousMonth !== previousMonth ||
    !Array.isArray(customers.content.rows)
  )
    return unavailable;
  const rows = customers.content.rows as unknown[];
  if (
    !rows.every(
      (
        row,
      ): row is {
        customerId: string;
        customerName?: string;
        previousMrrEurCents: number;
        currentMrrEurCents: number;
        mrrChangeEurCents: number;
      } =>
        typeof row === 'object' &&
        row !== null &&
        'customerId' in row &&
        'mrrChangeEurCents' in row &&
        typeof row.customerId === 'string' &&
        // Evidence saved before names were kept has none.
        (!('customerName' in row) ||
          (typeof row.customerName === 'string' && row.customerName !== '')) &&
        'previousMrrEurCents' in row &&
        'currentMrrEurCents' in row &&
        cents(row.previousMrrEurCents) &&
        cents(row.currentMrrEurCents) &&
        row.mrrChangeEurCents ===
          row.currentMrrEurCents - row.previousMrrEurCents &&
        (record.permittedCustomerIds.length === 0 ||
          record.permittedCustomerIds.includes(row.customerId)),
    )
  )
    return unavailable;
  const losses = rows
    .filter((row) => row.mrrChangeEurCents < 0)
    .sort(
      (a, b) =>
        a.mrrChangeEurCents - b.mrrChangeEurCents ||
        a.customerId.localeCompare(b.customerId),
    );
  if (
    losses.length > 5 ||
    !sameIds(
      losses.map((row) => row.customerId),
      record.driverCustomerIds,
    )
  )
    return unavailable;
  const drivers = losses.map((row) => ({
    classification: 'observed_fact' as const,
    text: `${row.customerName ? `${row.customerName} (${row.customerId})` : row.customerId} ${lossVerb(row)}: ${formatEur(row.mrrChangeEurCents)}.`,
    evidenceIds: [customers.evidenceId],
    customerId: row.customerId,
    ...(row.customerName ? { customerName: row.customerName } : {}),
    movement:
      row.currentMrrEurCents === 0
        ? ('churn' as const)
        : ('contraction' as const),
    previousMrrEurCents: row.previousMrrEurCents,
    mrrChangeEurCents: row.mrrChangeEurCents,
  }));
  const documents = roles.documents.flatMap((id) => {
    const item = byId.get(id);
    return item &&
      item.type === 'document_chunk' &&
      item.integrity === 'valid' &&
      typeof item.content.excerpt === 'string' &&
      item.content.excerpt.trim() !== '' &&
      typeof item.content.title === 'string' &&
      Array.isArray(item.scope.customerIds) &&
      item.scope.customerIds.length > 0 &&
      item.scope.customerIds.every(
        (id) => typeof id === 'string' && record.driverCustomerIds.includes(id),
      )
      ? [item]
      : [];
  });
  const context = documents.map((item) => ({
    classification: 'context' as const,
    text: item.content.excerpt,
    evidenceIds: [item.evidenceId],
  }));
  const previousMrr = previous.content.mrrEurCents as number;
  const currentMrr = current.content.mrrEurCents as number;
  const [largest] = losses;
  const claims = [
    {
      classification: 'calculated_delta' as const,
      text: headline(record.month, previousMrr, currentMrr),
      evidenceIds: [
        current.evidenceId,
        previous.evidenceId,
        calculation.evidenceId,
        movement.evidenceId,
      ],
    },
    {
      classification: 'observed_fact' as const,
      text: `It went from ${formatEur(previousMrr)} in ${monthName(previousMonth)} to ${formatEur(currentMrr)} in ${monthName(record.month)}. ${
        largest
          ? `The largest loss was ${largest.customerName ?? largest.customerId}, which ${lossVerb(largest)}.`
          : 'No customer left or paid less.'
      }`,
      evidenceIds: [
        previous.evidenceId,
        current.evidenceId,
        customers.evidenceId,
      ],
    },
    ...drivers,
    ...context,
  ] as const;
  const plans =
    roles.planBreakdown === undefined
      ? undefined
      : byId.get(roles.planBreakdown);
  const breakdown =
    plans &&
    plans.type === 'metric_query' &&
    plans.integrity !== 'invalid' &&
    plans.scope.metric === 'mrr' &&
    plans.scope.groupBy === 'plan' &&
    plans.scope.month === record.month &&
    sameFilters(plans, record) &&
    plans.content.month === record.month &&
    plans.content.groupBy === 'plan' &&
    plans.content.totalMrrEurCents === current.content.mrrEurCents &&
    plans.content.reconciles === (plans.integrity === 'valid')
      ? plans
      : undefined;
  const chartResult = mrrPlanChartSchema.safeParse(
    breakdown && {
      chartType: 'bar',
      month: record.month,
      permittedCustomerIds: [...record.permittedCustomerIds],
      sourceEvidenceId: breakdown.evidenceId,
      reconciles: breakdown.content.reconciles,
      unassignedMrrEurCents: breakdown.content.unassignedMrrEurCents,
      data: breakdown.content.rows,
    },
  );
  // Validate retained reconciliation; no derived metric is exposed here.
  const chart =
    chartResult.success &&
    breakdown &&
    cents(breakdown.content.groupedMrrEurCents) &&
    chartResult.data.data.reduce((sum, row) => sum + row.mrrEurCents, 0) ===
      breakdown.content.groupedMrrEurCents &&
    breakdown.content.groupedMrrEurCents +
      chartResult.data.unassignedMrrEurCents ===
      breakdown.content.totalMrrEurCents
      ? chartResult.data
      : undefined;
  const waterfall = createRetainedMrrWaterfall(
    movement.content,
    movement.evidenceId,
  );
  const trendItem =
    roles.trend === undefined ? undefined : byId.get(roles.trend);
  const trendResult = mrrTrendSchema.safeParse(
    trendItem &&
      trendItem.type === 'metric_query' &&
      trendItem.integrity === 'valid' &&
      trendItem.scope.metric === 'mrr_trend' &&
      trendItem.scope.month === record.month &&
      sameFilters(trendItem, record) && {
        sourceEvidenceId: trendItem.evidenceId,
        data: trendItem.content.months,
      },
  );
  // The line must end in the two totals the answer states.
  const trend =
    trendResult.success &&
    trendResult.data.data.at(-1)?.mrrEurCents === currentMrr &&
    trendResult.data.data.at(-2)?.mrrEurCents === previousMrr
      ? trendResult.data
      : undefined;
  const citedIds = new Set(claims.flatMap((claim) => claim.evidenceIds));
  if (chart) citedIds.add(chart.sourceEvidenceId);
  if (waterfall) citedIds.add(waterfall.sourceEvidenceId);
  if (trend) citedIds.add(trend.sourceEvidenceId);
  const result = investigationAnswerSchema.safeParse({
    investigationId: record.investigationId,
    scope: {
      month: record.month,
      comparison: 'previous_period',
      permittedCustomerIds: [...record.permittedCustomerIds],
    },
    answer: claims[0],
    summary: claims[1],
    drivers,
    unknowns: [
      ...(largest
        ? [
            losses.length === 1
              ? `Why ${largest.customerName ?? largest.customerId} ${lossVerb(largest)}.`
              : 'Why these customers left or paid less.',
          ]
        : []),
      // Five is the most that are ranked, so there may be more.
      ...(losses.length === 5
        ? ['Whether other customers had smaller losses.']
        : []),
      ...(largest && context.length === 0
        ? [
            record.warnings.includes('knowledge_search_unavailable')
              ? 'What company documents say about these customers. The search failed.'
              : 'What company documents say about these customers. None were found for these months.',
          ]
        : []),
      ...(previousMrr === 0
        ? [
            `The change in percent, because MRR in ${monthName(previousMonth)} was zero.`,
          ]
        : []),
      ...(chart
        ? chart.reconciles
          ? []
          : [
              `Which plan ${formatEur(chart.unassignedMrrEurCents)} of MRR belongs to.`,
            ]
        : ['How MRR splits by plan. The breakdown is unavailable.']),
    ],
    context,
    limitations: [
      ...new Set([
        ...record.warnings,
        ...(!chart
          ? [
              'MRR by plan chart is unavailable: usable breakdown evidence is missing.',
            ]
          : !chart.reconciles
            ? ['MRR by plan is incomplete; unassigned MRR is shown separately.']
            : []),
        'Customer drivers show at most five ranked movements; they are not a complete decomposition.',
        ...(context.length === 0
          ? ['No usable company knowledge was retrieved for these drivers.']
          : [
              'Document excerpts are contextual evidence; a causal link to MRR movement is unconfirmed.',
            ]),
      ]),
    ],
    evidence: items
      .filter((item) => citedIds.has(item.evidenceId))
      .map((item) => ({
        evidenceId: item.evidenceId,
        sourceRef: item.sourceRef,
        type: item.type,
        freshness: item.freshness,
        ...(item.type === 'metric_query'
          ? { sourceStatus: item.scope.sourceStatus }
          : {}),
      })),
    ...(chart ? { chart } : {}),
    ...(waterfall ? { waterfall } : {}),
    ...(trend ? { trend } : {}),
    recommendedNextStep: {
      owner: 'Revenue operations',
      text:
        losses.length > 0
          ? 'Review the cited account movements and confirm cancellation or contraction reasons with account owners.'
          : 'Review the reconciled movement evidence before opening an investigation with a different scope.',
      customerIds: losses.map((row) => row.customerId),
    },
  });
  return result.success ? { status: 'ok', answer: result.data } : unavailable;
}

function cents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function monthName(month: string): string {
  return new Date(`${month}T00:00:00Z`).toLocaleDateString('en', {
    month: 'long',
    timeZone: 'UTC',
  });
}

/** States the change. A percentage needs MRR to compare with. */
function headline(month: string, previous: number, current: number): string {
  const change = current - previous;
  if (change === 0) return `MRR did not change in ${monthName(month)}.`;
  const percent = Number(((Math.abs(change) / previous) * 100).toFixed(1));
  const share =
    previous === 0
      ? ''
      : ` (${percent === 0 ? 'less than 0.1' : percent.toLocaleString('en')}%)`;
  return `MRR ${change < 0 ? 'fell' : 'rose'} ${formatEur(Math.abs(change))}${share} in ${monthName(month)}.`;
}

/** MRR shows that a customer left or paid less, not that it cancelled. */
function lossVerb({ currentMrrEurCents }: { currentMrrEurCents: number }) {
  return currentMrrEurCents === 0 ? 'left' : 'paid less';
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length &&
    new Set(left).size === left.length &&
    left.every((id) => right.includes(id))
  );
}

function sameFilters(
  item: InvestigationEvidence,
  record: InvestigationRecord,
): boolean {
  const filters = item.scope.filters;
  if (typeof filters !== 'object' || filters === null || Array.isArray(filters))
    return false;
  const fields = filters as Record<string, unknown>;
  if (Object.keys(fields).some((key) => key !== 'customerIds')) return false;
  const ids = fields.customerIds ?? [];
  return (
    Array.isArray(ids) &&
    ids.every((id) => typeof id === 'string') &&
    sameIds(ids, record.permittedCustomerIds)
  );
}

function metricAt(
  item: InvestigationEvidence,
  record: InvestigationRecord,
  month: string,
): boolean {
  return (
    item.type === 'metric_query' &&
    item.integrity === 'valid' &&
    item.scope.metric === 'mrr' &&
    item.scope.month === month &&
    item.content.month === month &&
    cents(item.content.mrrEurCents) &&
    sameFilters(item, record)
  );
}

function references(item: InvestigationEvidence, ...ids: string[]): boolean {
  const inputs = item.content.inputEvidenceIds;
  return Array.isArray(inputs) && sameIds(inputs, ids);
}

function referencesMetricScope(
  item: InvestigationEvidence,
  byId: Map<string, InvestigationEvidence>,
  record: InvestigationRecord,
): boolean {
  const inputs = item.content.inputEvidenceIds;
  if (
    !Array.isArray(inputs) ||
    inputs.length !== 2 ||
    new Set(inputs).size !== 2
  )
    return false;
  const current = byId.get(inputs[1] as string);
  const previous = byId.get(inputs[0] as string);
  return (
    current !== undefined &&
    previous !== undefined &&
    metricAt(current, record, item.content.currentMonth as string) &&
    metricAt(previous, record, item.content.previousMonth as string)
  );
}
