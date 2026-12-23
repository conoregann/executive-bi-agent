import type { InvestigationAnswer } from '@executive-bi/schemas';

export function monthLabel(value: string) {
  return new Date(value.slice(0, 7) + '-01T12:00:00Z').toLocaleDateString(
    'en',
    {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    },
  );
}

/** `August`, for places where the year is already shown. */
export function monthName(value: string) {
  return monthLabel(value).split(' ')[0]!;
}

/** `Germany` for `DE`. Billing countries are ISO 3166 codes. */
export function countryName(code: string | null) {
  if (code === null) return 'no country';
  try {
    return new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function customerScope(
  customerIds: readonly string[],
  names?: ReadonlyMap<string, string>,
) {
  return (
    customerIds.map((id) => names?.get(id) ?? id).join(', ') || 'All customers'
  );
}

/** Describes cited evidence in words. */
export function citationLabel(answer: InvestigationAnswer, id: string) {
  const item = answer.evidence.find(
    (evidenceItem) => evidenceItem.evidenceId === id,
  );
  if (!item) return 'Inspect evidence';
  if (item.type === 'metric_query') {
    const ref = item.sourceRef;
    if (ref.startsWith('mrr_movement:')) {
      return `Inspect customer MRR movements · ${ref.split(':')[1] ?? ''}`;
    }
    const period = /mrr:(\d{4}-\d{2})/.exec(ref)?.[1];
    if (ref.includes(':by:plan'))
      return `Inspect MRR by plan${period ? ` · ${period}` : ''}`;
    if (ref.startsWith('mrr:'))
      return `Inspect total MRR${period ? ` · ${period}` : ''}`;
    return 'Inspect metric query';
  }
  if (item.type === 'document_chunk')
    return `Inspect source excerpt · ${item.sourceRef}`;
  if (item.type === 'calculation') {
    return item.sourceRef === 'mrr_calculation'
      ? 'Inspect month comparison calculation'
      : 'Inspect revenue movement reconciliation';
  }
  return 'Inspect evidence';
}

/** `1 September 2026`. */
export function dayLabel(value: string) {
  return new Date(value).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
