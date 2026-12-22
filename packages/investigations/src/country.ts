import {
  countryFollowUpRecordSchema,
  countryFollowUpRequestSchema,
  countryFollowUpAnswerSchema,
  countryMrrComparisonSchema,
  investigationEvidenceSchema,
  type CountryFollowUpRecord,
  type CountryFollowUpAnswer,
  type InvestigationEvidence,
} from '@executive-bi/schemas';
import { synthesizeMrrDeclineAnswer } from './answer.js';
import type { FollowUpDefinition } from './engine.js';

const supportedQuestion =
  /^(?:break that down by country|compare germany with (?:the )?(?:uk|united kingdom))[.!?]?$/iu;

/** Splits the change in an MRR answer by country, for the same customers. */
export const countryFollowUp: FollowUpDefinition<
  { investigationId: string; question?: string | undefined },
  CountryFollowUpRecord
> = {
  kind: 'mrr_country_follow_up',
  acceptsParent: (record, evidence) =>
    record.kind === 'mrr_decline' &&
    synthesizeMrrDeclineAnswer(record, evidence).status === 'ok',
  request: countryFollowUpRequestSchema,
  rejects: ({ question }) =>
    question === undefined || supportedQuestion.test(question)
      ? undefined
      : {
          status: 'unsupported',
          error:
            'Only “Break that down by country” or “Compare Germany with the UK” is supported. Use a new investigation for other periods, metrics or filters.',
        },
  record: countryFollowUpRecordSchema,
  steps: [
    'breakdown_mrr_by_country_previous',
    'breakdown_mrr_by_country_current',
  ],
  maximumToolCalls: 2,
  tool: 'compare_country_mrr',
  run: async (tools, { record: parent }) =>
    tools.compareCountryMrr
      ? tools.compareCountryMrr({
          month: parent.month,
          ...(parent.permittedCustomerIds.length
            ? { filters: { customerIds: parent.permittedCustomerIds } }
            : {}),
        })
      : {
          status: 'data_unavailable',
          evidence: [],
          warnings: ['country_comparison_unavailable'],
        },
  // The country totals must equal the totals the parent already answered with.
  fromParent: ({ record, evidence }) =>
    record.kind === 'mrr_decline' && record.evidenceRoles
      ? {
          evidence: evidence
            .filter(
              (item) =>
                item.type === 'metric_query' &&
                item.scope.metric === 'mrr' &&
                item.scope.groupBy === undefined,
            )
            .map((item) => ({
              ...structuredClone(item),
              evidenceId: `parent_${item.evidenceId}`,
            })),
          roles: {
            parentPrevious: `parent_${record.evidenceRoles.previousMrr}`,
            parentCurrent: `parent_${record.evidenceRoles.currentMrr}`,
          },
        }
      : undefined,
  answer: synthesizeCountryFollowUpAnswer,
  blockedWarning: 'country_comparison_unavailable_or_not_reconciled',
};

/** Validates retained provenance and copies trusted values; no tools run on reads. */
export function synthesizeCountryFollowUpAnswer(
  record: CountryFollowUpRecord,
  evidence: readonly InvestigationEvidence[],
):
  | { status: 'ok'; answer: CountryFollowUpAnswer }
  | { status: 'answer_unavailable'; error: string } {
  const unavailable = {
    status: 'answer_unavailable' as const,
    error: 'Required reconciled country evidence is unavailable.',
  };
  const roles = record.evidenceRoles;
  if (
    !countryFollowUpRecordSchema.safeParse(record).success ||
    record.status !== 'completed' ||
    !roles ||
    !investigationEvidenceSchema.array().safeParse(evidence).success
  )
    return unavailable;
  const byId = new Map(evidence.map((item) => [item.evidenceId, item]));
  if (
    byId.size !== evidence.length ||
    record.evidenceIds.length !== evidence.length ||
    !record.evidenceIds.every((id) => byId.has(id))
  )
    return unavailable;
  const calculation = byId.get(roles.calculation);
  if (
    !calculation ||
    calculation.type !== 'calculation' ||
    calculation.source !== 'trusted_mrr_service' ||
    calculation.integrity === 'invalid'
  )
    return unavailable;
  // Calculation metadata is separate from the typed comparison payload.
  const { formula, inputEvidenceIds, ...values } = calculation.content;
  const retained = countryMrrComparisonSchema.safeParse(values);
  if (
    !retained.success ||
    typeof formula !== 'string' ||
    retained.data.currentMonth !== record.month ||
    !Array.isArray(inputEvidenceIds) ||
    inputEvidenceIds.length !== 2 ||
    inputEvidenceIds[0] !== roles.previous ||
    inputEvidenceIds[1] !== roles.current
  )
    return unavailable;
  const comparison = retained.data;
  const sameScope = (item: InvestigationEvidence) => {
    const filters = item.scope.filters;
    if (
      typeof filters !== 'object' ||
      filters === null ||
      Array.isArray(filters)
    )
      return false;
    const typed = filters as Record<string, unknown>;
    const ids = typed.customerIds ?? [];
    return (
      Object.keys(typed).every((key) => key === 'customerIds') &&
      Array.isArray(ids) &&
      ids.length === record.permittedCustomerIds.length &&
      new Set(ids).size === ids.length &&
      ids.every((id) => record.permittedCustomerIds.includes(id as string))
    );
  };
  for (const [queryId, parentId, month, total, field] of [
    [
      roles.previous,
      roles.parentPrevious,
      comparison.previousMonth,
      comparison.previousMrrEurCents,
      'previousMrrEurCents',
    ],
    [
      roles.current,
      roles.parentCurrent,
      comparison.currentMonth,
      comparison.currentMrrEurCents,
      'currentMrrEurCents',
    ],
  ] as const) {
    const query = byId.get(queryId);
    const parentTotal = byId.get(parentId);
    if (
      !query ||
      !parentTotal ||
      parentTotal.type !== 'metric_query' ||
      parentTotal.source !== 'analytics.subscription_month' ||
      parentTotal.integrity !== 'valid' ||
      parentTotal.scope.metric !== 'mrr' ||
      parentTotal.scope.month !== month ||
      parentTotal.scope.groupBy !== undefined ||
      parentTotal.content.month !== month ||
      parentTotal.content.mrrEurCents !== total ||
      !sameScope(parentTotal) ||
      query.type !== 'metric_query' ||
      query.source !== 'analytics.subscription_month' ||
      query.integrity === 'invalid' ||
      query.scope.metric !== 'mrr' ||
      query.scope.groupBy !== 'country' ||
      query.scope.month !== month ||
      !sameScope(query) ||
      query.content.month !== month ||
      query.content.groupBy !== 'country' ||
      query.content.totalMrrEurCents !== total ||
      !Array.isArray(query.content.rows)
    )
      return unavailable;
    const rows = query.content.rows as {
      dimensionValue: string;
      mrrEurCents: number;
    }[];
    if (
      !rows.every(
        (row) =>
          typeof row === 'object' &&
          row !== null &&
          typeof row.dimensionValue === 'string' &&
          row.dimensionValue.trim() &&
          Number.isSafeInteger(row.mrrEurCents) &&
          row.mrrEurCents >= 0,
      ) ||
      new Set(rows.map((row) => row.dimensionValue)).size !== rows.length ||
      !Number.isSafeInteger(query.content.unassignedMrrEurCents) ||
      (query.content.unassignedMrrEurCents as number) < 0
    )
      return unavailable;
    const grouped = rows.reduce((total, row) => total + row.mrrEurCents, 0);
    if (
      grouped + (query.content.unassignedMrrEurCents as number) !== total ||
      query.content.groupedMrrEurCents !== grouped ||
      query.content.reconciles !== (query.content.unassignedMrrEurCents === 0)
    )
      return unavailable;
    if (
      !rows.every((row) =>
        comparison.rows.some(
          (result) =>
            result.country === row.dimensionValue &&
            result[field] === row.mrrEurCents,
        ),
      ) ||
      !comparison.rows.every(
        (row) =>
          row[field] ===
          (row.country === null
            ? query.content.unassignedMrrEurCents
            : (rows.find((source) => source.dimensionValue === row.country)
                ?.mrrEurCents ?? 0)),
      )
    )
      return unavailable;
  }
  const countries = new Set(
    [roles.previous, roles.current].flatMap((id) =>
      (byId.get(id)!.content.rows as { dimensionValue: string }[]).map(
        (row) => row.dimensionValue,
      ),
    ),
  );
  if (
    comparison.rows.some(
      (row) => row.country !== null && !countries.has(row.country),
    )
  )
    return unavailable;
  const parsed = countryFollowUpAnswerSchema.safeParse({
    investigationId: record.investigationId,
    parentInvestigationId: record.parentInvestigationId,
    permittedCustomerIds: [...record.permittedCustomerIds],
    comparison,
    evidence: [...evidence],
    sourceEvidenceIds: [roles.previous, roles.current, roles.calculation],
    limitations: [
      'Country changes represent changes in country totals. Customers changing country can move MRR between countries; these changes are not churn or acquisition.',
      ...(comparison.missingDimensions
        ? [
            'Some MRR has no country dimension; unassigned amounts are shown explicitly.',
          ]
        : []),
    ],
  });
  return parsed.success ? { status: 'ok', answer: parsed.data } : unavailable;
}
