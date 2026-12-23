import { formatEur, type InvestigationEvidence } from '@executive-bi/schemas';
import { countryName, customerScope, monthLabel, monthName } from './format.ts';
import type { TrailTarget } from './use-investigation.ts';

/** One line of a calculation, such as `July −€146,000`. */
export type Line = { label: string; value: string; result?: boolean };

export type SourceRecord = {
  key: string;
  month: string;
  name: string;
  detail: string;
  value: string;
};

type Content = Record<string, unknown>;

const number = (value: unknown) =>
  typeof value === 'number' ? value : undefined;
const string = (value: unknown) => (typeof value === 'string' ? value : '');
const list = (value: unknown) =>
  Array.isArray(value) ? (value as Content[]) : [];

function line(
  label: string,
  cents: unknown,
  options: { signed?: boolean; negate?: boolean; result?: boolean } = {},
): Line[] {
  const value = number(cents);
  if (value === undefined) return [];
  return [
    {
      label,
      value: formatEur(options.negate ? -value : value, {
        signed: options.signed ?? false,
      }),
      ...(options.result ? { result: true } : {}),
    },
  ];
}

/** The row a figure came from, or the totals when it covers every row. */
function focusedRow(content: Content, { focus }: TrailTarget) {
  return focus
    ? list(content.rows).find((row) => row[focus.field] === focus.value)
    : content;
}

/** Lays out the values a calculation stored. Nothing is calculated here. */
export function calculationLines(
  { content }: InvestigationEvidence,
  inputs: readonly InvestigationEvidence[],
  target: TrailTarget,
): Line[] {
  if ('absoluteChangeEurCents' in content) {
    const [current, previous] = inputs.map((item) => item.content);
    if (!current || !previous) return [];
    return [
      ...line(monthName(string(current.month)), current.mrrEurCents),
      ...line(monthName(string(previous.month)), previous.mrrEurCents, {
        negate: true,
      }),
      ...line('Change', content.absoluteChangeEurCents, {
        signed: true,
        result: true,
      }),
    ];
  }
  if ('churnedMrrEurCents' in content)
    return [
      ...line(
        monthName(string(content.previousMonth)),
        content.priorMrrEurCents,
      ),
      ...line('New or returning', content.newMrrEurCents, { signed: true }),
      ...line('Paid more', content.expansionMrrEurCents, { signed: true }),
      ...line('Paid less', content.contractionMrrEurCents, { negate: true }),
      ...line('Left', content.churnedMrrEurCents, { negate: true }),
      ...line(
        monthName(string(content.currentMonth)),
        content.currentMrrEurCents,
        { result: true },
      ),
    ];
  if ('churnedCustomers' in content)
    return [
      {
        label: `Paying in ${monthName(string(content.previousMonth))}`,
        value: String(content.startingCustomers),
      },
      {
        label: `No longer paying in ${monthName(string(content.currentMonth))}`,
        value: String(content.churnedCustomers),
      },
      {
        label: 'Customer churn rate',
        value: percent(content.rate),
        result: true,
      },
    ];
  const row = focusedRow(content, target);
  if (!row || !('mrrChangeEurCents' in row)) return [];
  return [
    ...line(monthName(string(content.currentMonth)), row.currentMrrEurCents),
    ...line(monthName(string(content.previousMonth)), row.previousMrrEurCents, {
      negate: true,
    }),
    ...line('Change', row.mrrChangeEurCents, { signed: true, result: true }),
    ...line('Gains within the change', row.positiveOffsetsEurCents, {
      signed: true,
    }),
    ...line(
      'Losses beyond the five largest',
      row.remainingNetMovementEurCents,
      { signed: true },
    ),
  ];
}

export function percent(rate: unknown) {
  return typeof rate === 'number'
    ? `${(rate * 100).toLocaleString('en', { maximumFractionDigits: 2 })}%`
    : 'Not available';
}

/** Says what a query asked for, in words. */
export function queryLabel({ scope, content }: InvestigationEvidence): string {
  const month = monthLabel(string(scope.month));
  const filters = (scope.filters ?? {}) as { customerIds?: string[] };
  const customers = customerScope(filters.customerIds ?? []).replace(
    /^All/u,
    'all',
  );
  const subject =
    scope.metric === 'customer_mrr_movement'
      ? `Largest changes in MRR by customer, ${monthName(string(content.previousMonth))} to ${month}`
      : scope.metric === 'mrr_trend'
        ? `MRR at the end of each month to ${month}`
        : scope.metric === 'customer_churn_cohort'
          ? `Customers paying at the end of ${month}`
          : scope.metric === 'customer_country_mrr'
            ? `MRR by customer in ${countryName(string(scope.country) || null)}, ${month}`
            : scope.groupBy
              ? `MRR by ${string(scope.groupBy)}, ${month}`
              : `MRR at the end of ${month}`;
  return `${subject}, for ${customers}`;
}

/** The value a query returned for the figure, when it has a single one. */
export function queryValue(
  { content }: InvestigationEvidence,
  { focus }: TrailTarget,
): string | undefined {
  if (focus?.field === 'month') {
    const month = list(content.months).find(
      (item) => item.month === focus.value,
    );
    const cents = number(month?.mrrEurCents);
    return cents === undefined ? undefined : formatEur(cents);
  }
  const row = focus
    ? list(content.rows).find((item) =>
        focus.field === 'customerId'
          ? item.customerId === focus.value
          : item.dimensionValue === focus.value,
      )
    : content;
  const cents = number(row?.mrrEurCents) ?? number(row?.totalMrrEurCents);
  if (cents !== undefined) return formatEur(cents);
  const customers = number(content.activeCustomers);
  return customers === undefined ? undefined : `${customers} customers`;
}

/** The stored rows behind a figure: subscriptions, or customers in a country. */
export function sourceRecords(
  items: readonly InvestigationEvidence[],
  { focus }: TrailTarget,
): SourceRecord[] {
  return items.flatMap(({ content, scope }) => {
    const rows =
      'records' in content
        ? list(content.records)
        : scope.metric === 'customer_country_mrr'
          ? list(content.rows)
          : [];
    return rows
      .filter(
        (row) =>
          focus?.field !== 'customerId' || row.customerId === focus.value,
      )
      .flatMap((row) => {
        const cents = number(row.mrrEurCents);
        if (cents === undefined) return [];
        const id = string(row.customerId);
        const month = string(row.month) || string(content.month);
        const subscription = string(row.subscriptionId);
        const cancelledAt = string(row.cancelledAt);
        return [
          {
            key: `${month}:${subscription || id}`,
            month,
            name: string(row.customerName) || id,
            detail: `${subscription || id}${cancelledAt ? `, cancelled ${dayLabel(cancelledAt)}` : ''}`,
            value: formatEur(cents),
          },
        ];
      });
  });
}

export function dayLabel(value: string) {
  return new Date(value).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
