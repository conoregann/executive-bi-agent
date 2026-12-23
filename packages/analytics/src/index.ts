import {
  isCalendarMonth,
  isIsoTimestamp,
  isRecord,
} from '@executive-bi/schemas';

export interface SubscriptionMonthRecord {
  customerId: string;
  customerName: string;
  subscriptionId: string;
  month: string;
  mrrEurCents: number;
  isActiveAtMonthEnd: boolean;
  cancelledAt: string | null;
  plan: string;
  country: string;
  region: string;
  industry: string;
  companySize: string;
}

export interface SubscriptionMonthRepository {
  getMonth(month: string): Promise<readonly SubscriptionMonthRecord[]>;
  coverage(month: string): Promise<PeriodCoverage>;
  freshness(): Promise<string>;
  /** Every month with coverage, oldest first. */
  months(): Promise<readonly ({ month: string } & PeriodCoverage)[]>;
  /** MRR at the end of each month that has rows, oldest first. */
  monthlyMrr(customerIds?: readonly string[]): Promise<readonly MonthlyMrr[]>;
  /** Customers with their latest name, by name. */
  customers(customerIds?: readonly string[]): Promise<readonly Customer[]>;
}

export interface MonthlyMrr {
  month: string;
  mrrEurCents: number;
}

export interface Customer {
  customerId: string;
  customerName: string;
}

export interface PeriodCoverage {
  status: 'complete' | 'incomplete' | 'unavailable' | 'stale';
  freshness: string;
}

export interface SubscriptionMonthSnapshot {
  freshness: string;
  coverage: readonly ({ month: string } & PeriodCoverage)[];
  rows: readonly SubscriptionMonthRecord[];
}

export interface PostgresQueryClient {
  query(
    sql: string,
    parameters?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
}

const SUBSCRIPTION_MONTH_SQL = `
SELECT
  customer_id AS "customerId",
  customer_name AS "customerName",
  subscription_id AS "subscriptionId",
  month::text AS month,
  mrr_eur_cents::text AS "mrrEurCents",
  is_active_at_month_end AS "isActiveAtMonthEnd",
  CASE WHEN cancelled_at IS NULL THEN NULL ELSE to_char(cancelled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END AS "cancelledAt",
  plan,
  country,
  region,
  industry,
  company_size AS "companySize"
FROM analytics.subscription_month
WHERE month = $1::date
ORDER BY customer_id, subscription_id`;

const SUBSCRIPTION_MONTH_FRESHNESS_SQL = `
SELECT to_char(freshness AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS freshness
FROM analytics.subscription_month_freshness`;

const SUBSCRIPTION_MONTH_COVERAGE_SQL = `
SELECT status, to_char(freshness AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS freshness
FROM analytics.subscription_month_coverage
WHERE month = $1::date`;

const MONTHS_SQL = `
SELECT month::text AS month, status, to_char(freshness AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS freshness
FROM analytics.subscription_month_coverage
ORDER BY month`;

const MONTHLY_MRR_SQL = `
SELECT month::text AS month, SUM(mrr_eur_cents)::text AS "mrrEurCents"
FROM analytics.subscription_month
WHERE $1::text[] IS NULL OR customer_id = ANY($1)
GROUP BY month
ORDER BY month`;

const CUSTOMERS_SQL = `
SELECT DISTINCT ON (customer_id) customer_id AS "customerId", customer_name AS "customerName"
FROM analytics.subscription_month
WHERE $1::text[] IS NULL OR customer_id = ANY($1)
ORDER BY customer_id, month DESC`;

/**
 * Creates a deterministic, read-only adapter for metric-ready synthetic data.
 * The adapter rejects malformed source rows instead of allowing a metric layer
 * to calculate from an ambiguous snapshot.
 */
export function createSubscriptionMonthRepository(
  snapshot: SubscriptionMonthSnapshot,
): SubscriptionMonthRepository {
  if (!isIsoTimestamp(snapshot.freshness)) {
    throw new Error('Snapshot freshness must be an ISO timestamp.');
  }

  if (!Array.isArray(snapshot.coverage)) {
    throw new Error('Snapshot coverage must be an array.');
  }
  const coverageByMonth = new Map<string, PeriodCoverage>();
  for (const item of snapshot.coverage) {
    if (
      !isRecord(item) ||
      !isCalendarMonth(item.month) ||
      !isCoverageStatus(item.status) ||
      !isIsoTimestamp(item.freshness) ||
      coverageByMonth.has(item.month)
    ) {
      throw new Error('Invalid or duplicate subscription-month coverage.');
    }
    coverageByMonth.set(
      item.month,
      Object.freeze({ status: item.status, freshness: item.freshness }),
    );
  }

  const rowsByMonth = new Map<string, readonly SubscriptionMonthRecord[]>();
  const seenKeys = new Set<string>();
  const dimensionsByCustomerMonth = new Map<string, string>();
  for (const row of snapshot.rows) {
    validateRow(row);
    assertConsistentDimensions(row, dimensionsByCustomerMonth);
    const key = `${row.month}:${row.subscriptionId}`;
    if (seenKeys.has(key)) {
      throw new Error(`Duplicate subscription-month row: ${key}.`);
    }
    seenKeys.add(key);
    const rows = rowsByMonth.get(row.month) ?? [];
    rowsByMonth.set(row.month, [...rows, freezeRow(row)]);
  }
  for (const month of rowsByMonth.keys()) {
    if (!coverageByMonth.has(month)) {
      throw new Error(
        `Subscription-month rows lack coverage metadata: ${month}.`,
      );
    }
  }
  for (const [month, rows] of rowsByMonth) {
    rowsByMonth.set(month, Object.freeze(rows));
  }

  return {
    async getMonth(month) {
      if (!isCalendarMonth(month)) return [];
      return rowsByMonth.get(month) ?? [];
    },
    async coverage(month) {
      return (
        coverageByMonth.get(month) ?? {
          status: 'unavailable',
          freshness: snapshot.freshness,
        }
      );
    },
    async freshness() {
      return snapshot.freshness;
    },
    async months() {
      return [...coverageByMonth]
        .map(([month, coverage]) => ({ month, ...coverage }))
        .sort((a, b) => a.month.localeCompare(b.month));
    },
    async monthlyMrr(customerIds) {
      return [...rowsByMonth]
        .flatMap(([month, rows]) => {
          const scoped = rows.filter((row) => inScope(row, customerIds));
          return scoped.length === 0
            ? []
            : [
                {
                  month,
                  mrrEurCents: scoped.reduce(
                    (total, row) => total + row.mrrEurCents,
                    0,
                  ),
                },
              ];
        })
        .sort((a, b) => a.month.localeCompare(b.month));
    },
    async customers(customerIds) {
      const latest = [...snapshot.rows]
        .filter((row) => inScope(row, customerIds))
        .sort((a, b) => a.month.localeCompare(b.month));
      return byName(
        new Map(latest.map((row) => [row.customerId, row.customerName])),
      );
    },
  };
}

/** Reads only the approved metric-ready views through an injected PostgreSQL client. */
export function createPostgresSubscriptionMonthRepository(
  client: PostgresQueryClient,
): SubscriptionMonthRepository {
  return {
    async getMonth(month) {
      if (!isCalendarMonth(month)) return [];

      const result = await client.query(SUBSCRIPTION_MONTH_SQL, [month]);
      const seenKeys = new Set<string>();
      const dimensionsByCustomerMonth = new Map<string, string>();
      const rows = result.rows.map((databaseRow) => {
        const row = parsePostgresRow(databaseRow);
        if (row.month !== month) {
          throw new Error(
            'PostgreSQL returned a row outside the requested month.',
          );
        }
        assertConsistentDimensions(row, dimensionsByCustomerMonth);
        const key = `${row.month}:${row.subscriptionId}`;
        if (seenKeys.has(key)) {
          throw new Error(`Duplicate subscription-month row: ${key}.`);
        }
        seenKeys.add(key);
        return freezeRow(row);
      });
      return Object.freeze(rows);
    },
    async coverage(month) {
      if (!isCalendarMonth(month))
        return { status: 'unavailable', freshness: await this.freshness() };
      const result = await client.query(SUBSCRIPTION_MONTH_COVERAGE_SQL, [
        month,
      ]);
      if (result.rows.length > 1)
        throw new Error('Duplicate PostgreSQL coverage rows.');
      if (result.rows.length === 0)
        return { status: 'unavailable', freshness: await this.freshness() };
      const row = result.rows[0];
      if (!isCoverageStatus(row?.status) || !isIsoTimestamp(row.freshness)) {
        throw new Error(
          'PostgreSQL returned invalid subscription-month coverage.',
        );
      }
      return Object.freeze({ status: row.status, freshness: row.freshness });
    },
    async freshness() {
      const result = await client.query(SUBSCRIPTION_MONTH_FRESHNESS_SQL);
      if (result.rows.length !== 1) {
        throw new Error(
          'Expected exactly one subscription-month freshness row.',
        );
      }
      const freshness = result.rows[0]?.freshness;
      if (typeof freshness !== 'string' || !isIsoTimestamp(freshness)) {
        throw new Error('PostgreSQL returned invalid snapshot freshness.');
      }
      return freshness;
    },
    async months() {
      const { rows } = await client.query(MONTHS_SQL);
      return rows.map(({ month, status, freshness }) => {
        if (
          !isCalendarMonth(month) ||
          !isCoverageStatus(status) ||
          !isIsoTimestamp(freshness)
        )
          throw new Error(
            'PostgreSQL returned invalid subscription-month coverage.',
          );
        return { month, status, freshness };
      });
    },
    async monthlyMrr(customerIds) {
      const { rows } = await client.query(MONTHLY_MRR_SQL, [
        customerIds ?? null,
      ]);
      return rows.map(({ month, mrrEurCents }) => {
        if (!isCalendarMonth(month))
          throw new Error('PostgreSQL returned an invalid month.');
        return { month, mrrEurCents: parseCents(mrrEurCents) };
      });
    },
    async customers(customerIds) {
      const { rows } = await client.query(CUSTOMERS_SQL, [customerIds ?? null]);
      return byName(
        new Map(
          rows.map(({ customerId, customerName }) => {
            if (
              typeof customerId !== 'string' ||
              typeof customerName !== 'string' ||
              customerName === ''
            )
              throw new Error('PostgreSQL returned an invalid customer.');
            return [customerId, customerName];
          }),
        ),
      );
    },
  };
}

function inScope(
  { customerId }: SubscriptionMonthRecord,
  customerIds: readonly string[] | undefined,
): boolean {
  return customerIds === undefined || customerIds.includes(customerId);
}

function byName(names: ReadonlyMap<string, string>): Customer[] {
  return [...names]
    .map(([customerId, customerName]) => ({ customerId, customerName }))
    .sort(
      (a, b) =>
        a.customerName.localeCompare(b.customerName, 'en') ||
        a.customerId.localeCompare(b.customerId),
    );
}

function parseCents(value: unknown): number {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/u.test(value))
    throw new Error('PostgreSQL returned invalid MRR cents.');
  return Number(value);
}

function assertConsistentDimensions(
  row: SubscriptionMonthRecord,
  dimensionsByCustomerMonth: Map<string, string>,
): void {
  const key = `${row.month}:${row.customerId}`;
  const dimensions = JSON.stringify([
    row.customerName,
    row.plan,
    row.country,
    row.region,
    row.industry,
    row.companySize,
  ]);
  const previous = dimensionsByCustomerMonth.get(key);
  if (previous !== undefined && previous !== dimensions) {
    throw new Error(`Conflicting customer-month dimensions: ${key}.`);
  }
  dimensionsByCustomerMonth.set(key, dimensions);
}

function parsePostgresRow(
  value: Record<string, unknown>,
): SubscriptionMonthRecord {
  const mrrEurCents = parseCents(value.mrrEurCents);
  const row = {
    customerId: value.customerId,
    customerName: value.customerName,
    subscriptionId: value.subscriptionId,
    month: value.month,
    mrrEurCents,
    isActiveAtMonthEnd: value.isActiveAtMonthEnd,
    cancelledAt: value.cancelledAt,
    plan: value.plan,
    country: value.country,
    region: value.region,
    industry: value.industry,
    companySize: value.companySize,
  };
  validateRow(row);
  return row;
}

function validateRow(row: unknown): asserts row is SubscriptionMonthRecord {
  if (!isRecord(row)) {
    throw new Error('Subscription-month row must be an object.');
  }
  for (const field of [
    row.customerId,
    row.customerName,
    row.subscriptionId,
    row.plan,
    row.country,
    row.region,
    row.industry,
    row.companySize,
  ]) {
    if (typeof field !== 'string' || field.length === 0) {
      throw new Error(
        'Subscription-month identity and dimensions must be non-empty strings.',
      );
    }
  }
  if (!isCalendarMonth(row.month)) {
    throw new Error(`Invalid subscription-month value: ${String(row.month)}.`);
  }
  if (
    typeof row.mrrEurCents !== 'number' ||
    !Number.isSafeInteger(row.mrrEurCents) ||
    row.mrrEurCents < 0
  ) {
    throw new Error('MRR must be a non-negative integer number of EUR cents.');
  }
  if (typeof row.isActiveAtMonthEnd !== 'boolean') {
    throw new Error('isActiveAtMonthEnd must be boolean.');
  }
  if (row.isActiveAtMonthEnd !== row.mrrEurCents > 0) {
    throw new Error(
      'Active subscriptions must have positive MRR; inactive subscriptions must have zero MRR.',
    );
  }
  if (row.cancelledAt !== null && !isIsoTimestamp(row.cancelledAt)) {
    throw new Error('cancelledAt must be null or an ISO timestamp.');
  }
}

function freezeRow(row: SubscriptionMonthRecord): SubscriptionMonthRecord {
  return Object.freeze({ ...row });
}

function isCoverageStatus(value: unknown): value is PeriodCoverage['status'] {
  return (
    value === 'complete' ||
    value === 'incomplete' ||
    value === 'unavailable' ||
    value === 'stale'
  );
}
