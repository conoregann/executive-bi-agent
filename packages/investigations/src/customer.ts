import {
  customerCountryQueryEvidenceSchema,
  customerFollowUpRecordSchema,
  customerFollowUpRequestSchema,
  customerFollowUpAnswerSchema,
  customerCountryContributionsSchema,
  countryFollowUpRecordSchema,
  investigationEvidenceSchema,
  type CustomerFollowUpRecord,
  type CustomerFollowUpAnswer,
  type InvestigationEvidence,
} from '@executive-bi/schemas';
import { synthesizeCountryFollowUpAnswer } from './country.js';
import type { FollowUpDefinition, InvestigationSource } from './engine.js';

/** Names the customers behind one country's change in a country comparison. */
export const customerFollowUp: FollowUpDefinition<
  { investigationId: string; country: string | null },
  CustomerFollowUpRecord
> = {
  kind: 'mrr_customer_follow_up',
  // Unusable evidence in an accepted parent is stored as a blocked child.
  acceptsParent: (record) => record.kind === 'mrr_country_follow_up',
  request: customerFollowUpRequestSchema,
  rejects: ({ country }, parent) => {
    const answer = countryAnswer(parent);
    return answer &&
      !answer.comparison.rows.some((row) => row.country === country)
      ? {
          status: 'invalid_request',
          error: 'Country must exist in the retained comparison.',
        }
      : undefined;
  },
  record: customerFollowUpRecordSchema,
  fields: ({ country }) => ({ country }),
  steps: ['get_customer_country_contributions'],
  maximumToolCalls: 1,
  tool: 'get_customer_country_contributions',
  run: async (tools, parent, { country }) => {
    const unavailable = (warning: string) => ({
      status: 'data_unavailable' as const,
      evidence: [],
      warnings: [warning],
    });
    if (!countryAnswer(parent))
      return unavailable('parent_evidence_unavailable');
    const { month, permittedCustomerIds } = parent.record;
    return tools.getCustomerCountryContributions
      ? tools.getCustomerCountryContributions({
          month,
          country,
          ...(permittedCustomerIds.length
            ? { filters: { customerIds: permittedCustomerIds } }
            : {}),
        })
      : unavailable('customer_contributions_unavailable');
  },
  fromParent: snapshotOf,
  answer: synthesizeCustomerFollowUpAnswer,
  blockedWarning: 'customer_contributions_unavailable_or_not_reconciled',
};

function countryAnswer({ record, evidence }: InvestigationSource) {
  if (record.kind !== 'mrr_country_follow_up') return undefined;
  const result = synthesizeCountryFollowUpAnswer(record, evidence);
  return result.status === 'ok' ? result.answer : undefined;
}

/** Copies the country record and its evidence under local IDs and input links. */
function snapshotOf({ record, evidence }: InvestigationSource) {
  if (record.kind !== 'mrr_country_follow_up') return undefined;
  const local = (id: unknown) => `country_${String(id)}`;
  const copied = evidence.map((item) => ({
    ...structuredClone(item),
    evidenceId: local(item.evidenceId),
    content: {
      ...structuredClone(item.content),
      ...(Array.isArray(item.content.inputEvidenceIds)
        ? { inputEvidenceIds: item.content.inputEvidenceIds.map(local) }
        : {}),
    },
  }));
  const evidenceIds = copied.map((item) => item.evidenceId);
  const now = new Date().toISOString();
  const snapshot: InvestigationEvidence = {
    evidenceId: 'country_snapshot',
    type: 'calculation',
    source: 'investigation_snapshot',
    sourceRef: record.investigationId,
    observedAt: record.month,
    retrievedAt: now,
    freshness: now,
    integrity: 'valid',
    scope: { parentInvestigationId: record.investigationId },
    content: {
      record: {
        ...structuredClone(record),
        evidenceIds,
        ...(record.evidenceRoles
          ? {
              evidenceRoles: Object.fromEntries(
                Object.entries(record.evidenceRoles).map(([role, id]) => [
                  role,
                  local(id),
                ]),
              ),
            }
          : {}),
      },
      formula: 'immutable country comparison snapshot',
      inputEvidenceIds: evidenceIds,
    },
  };
  return {
    evidence: [...copied, snapshot],
    roles: { parent: snapshot.evidenceId },
  };
}

/** Reads only retained evidence and rejects changed values or provenance. */
export function synthesizeCustomerFollowUpAnswer(
  record: CustomerFollowUpRecord,
  evidence: readonly InvestigationEvidence[],
):
  | { status: 'ok'; answer: CustomerFollowUpAnswer }
  | { status: 'answer_unavailable'; error: string } {
  const unavailable = {
    status: 'answer_unavailable' as const,
    error: 'Required reconciled customer evidence is unavailable.',
  };
  const roles = record.evidenceRoles;
  if (
    !customerFollowUpRecordSchema.safeParse(record).success ||
    record.status !== 'completed' ||
    !roles ||
    record.plan.investigationId !== record.investigationId ||
    new Set(record.permittedCustomerIds).size !==
      record.permittedCustomerIds.length ||
    !investigationEvidenceSchema.array().safeParse(evidence).success
  )
    return unavailable;
  const byId = new Map(evidence.map((item) => [item.evidenceId, item]));
  if (
    byId.size !== evidence.length ||
    new Set(record.evidenceIds).size !== evidence.length ||
    record.evidenceIds.length !== evidence.length ||
    !record.evidenceIds.every((id) => byId.has(id))
  )
    return unavailable;
  const snapshot = byId.get(roles.parent);
  const parent = countryFollowUpRecordSchema.safeParse(
    snapshot?.content.record,
  );
  if (
    !parent.success ||
    snapshot?.source !== 'investigation_snapshot' ||
    snapshot.type !== 'calculation' ||
    snapshot.integrity !== 'valid' ||
    snapshot.sourceRef !== record.parentInvestigationId ||
    snapshot.scope.parentInvestigationId !== record.parentInvestigationId ||
    evidence.length !== parent.data.evidenceIds.length + 4 ||
    parent.data.investigationId !== record.parentInvestigationId ||
    parent.data.month !== record.month ||
    !sameIds(parent.data.permittedCustomerIds, record.permittedCustomerIds) ||
    !Array.isArray(snapshot.content.inputEvidenceIds) ||
    !sameIds(snapshot.content.inputEvidenceIds, parent.data.evidenceIds)
  )
    return unavailable;
  const parentEvidence = parent.data.evidenceIds.map((id) => byId.get(id));
  if (parentEvidence.some((item) => !item)) return unavailable;
  const parentAnswer = synthesizeCountryFollowUpAnswer(
    parent.data,
    parentEvidence as InvestigationEvidence[],
  );
  if (parentAnswer.status !== 'ok') return unavailable;
  const retainedCountry = parentAnswer.answer.comparison.rows.find(
    (row) => row.country === record.country,
  );
  if (!retainedCountry) return unavailable;
  const calculation = byId.get(roles.calculation);
  if (
    !calculation ||
    calculation.source !== 'trusted_mrr_service' ||
    calculation.type !== 'calculation' ||
    calculation.integrity !== 'valid' ||
    parent.data.evidenceIds.includes(calculation.evidenceId)
  )
    return unavailable;
  const { formula, inputEvidenceIds, ...payload } = calculation.content;
  const parsed = customerCountryContributionsSchema.safeParse(payload);
  if (
    !parsed.success ||
    typeof formula !== 'string' ||
    !Array.isArray(inputEvidenceIds) ||
    inputEvidenceIds.length !== 2 ||
    inputEvidenceIds[0] !== roles.previous ||
    inputEvidenceIds[1] !== roles.current
  )
    return unavailable;
  const value = parsed.data;
  if (
    value.country !== record.country ||
    value.currentMonth !== record.month ||
    value.previousMonth !== parentAnswer.answer.comparison.previousMonth ||
    (
      [
        'previousMrrEurCents',
        'currentMrrEurCents',
        'mrrChangeEurCents',
      ] as const
    ).some((key) => value[key] !== retainedCountry[key]) ||
    (record.permittedCustomerIds.length > 0 &&
      value.rows.some(
        (row) => !record.permittedCustomerIds.includes(row.customerId),
      ))
  )
    return unavailable;
  for (const [queryId, month, field] of [
    [roles.previous, value.previousMonth, 'previousMrrEurCents'],
    [roles.current, value.currentMonth, 'currentMrrEurCents'],
  ] as const) {
    const query = byId.get(queryId);
    if (
      !query ||
      !customerCountryQueryEvidenceSchema.safeParse(query).success ||
      parent.data.evidenceIds.includes(query.evidenceId) ||
      query.type !== 'metric_query' ||
      query.source !== 'analytics.subscription_month' ||
      query.integrity !== 'valid' ||
      query.scope.metric !== 'customer_country_mrr' ||
      query.scope.month !== month ||
      query.scope.country !== record.country ||
      query.content.month !== month ||
      query.content.country !== record.country ||
      query.content.mrrEurCents !== value[field]
    )
      return unavailable;
    const filters = query.scope.filters;
    if (
      !filters ||
      typeof filters !== 'object' ||
      Array.isArray(filters) ||
      Object.keys(filters).some((key) => key !== 'customerIds') ||
      !sameIds(
        (filters as { customerIds?: unknown }).customerIds ?? [],
        record.permittedCustomerIds,
      )
    )
      return unavailable;
    const queryRows =
      customerCountryQueryEvidenceSchema.parse(query).content.rows;
    if (
      queryRows.length !== value.rows.length ||
      queryRows.some(
        (row, index) =>
          row.customerId !== value.rows[index]!.customerId ||
          row.mrrEurCents !== value.rows[index]![field],
      )
    )
      return unavailable;
  }
  const answer = customerFollowUpAnswerSchema.safeParse({
    investigationId: record.investigationId,
    parentInvestigationId: record.parentInvestigationId,
    permittedCustomerIds: [...record.permittedCustomerIds],
    contributions: value,
    evidence: [...evidence],
    sourceEvidenceIds: [roles.previous, roles.current, roles.calculation],
    limitations: [
      'Customer contributions measure changes in country MRR, including country transfers. They do not classify churn or acquisition or explain business causes.',
      'The five largest negative contributions are shown. Positive offsets include all gains; remaining net movement includes all other losses. Full customer values remain inspectable in the evidence.',
      ...(record.country === null
        ? ['This row represents MRR without a country dimension.']
        : []),
    ],
  });
  return answer.success ? { status: 'ok', answer: answer.data } : unavailable;
}
function sameIds(a: unknown, b: readonly string[]): boolean {
  return (
    Array.isArray(a) &&
    a.length === b.length &&
    new Set(a).size === a.length &&
    a.every((id) => typeof id === 'string' && b.includes(id))
  );
}
