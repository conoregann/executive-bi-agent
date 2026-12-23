import {
  hasOnlyKeys,
  isCalendarMonth,
  isRecord,
  previousMonthOf,
  type InvestigationEvidence,
} from '@executive-bi/schemas';

export const METRIC_DEFINITION_VERSION = '1.0.0';

const FILTER_FIELDS = [
  'plan',
  'country',
  'region',
  'industry',
  'companySize',
] as const;

type FilterField = (typeof FILTER_FIELDS)[number];
type BreakdownDimension = FilterField;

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
  coverage(month: string): Promise<{
    status: 'complete' | 'incomplete' | 'unavailable' | 'stale';
    freshness: string;
  }>;
  freshness(): Promise<string>;
  months(): Promise<
    readonly {
      month: string;
      status: 'complete' | 'incomplete' | 'unavailable' | 'stale';
    }[]
  >;
  monthlyMrr(
    customerIds?: readonly string[],
  ): Promise<readonly { month: string; mrrEurCents: number }[]>;
}

export interface MetricFilters {
  plan?: string;
  country?: string;
  region?: string;
  industry?: string;
  companySize?: string;
  customerIds?: readonly string[];
}

export interface MetricResult<T> {
  status: 'ok' | 'invalid_request' | 'data_unavailable';
  value?: T;
  evidence: readonly InvestigationEvidence[];
  warnings: readonly string[];
  error?: string;
}

export interface MrrValue {
  month: string;
  mrrEurCents: number;
}

export interface MrrComparison {
  current: MrrValue;
  previous: MrrValue;
  absoluteChangeEurCents: number;
  percentChange: number | null;
}

export interface MrrMovement {
  currentMonth: string;
  previousMonth: string;
  priorMrrEurCents: number;
  currentMrrEurCents: number;
  newMrrEurCents: number;
  expansionMrrEurCents: number;
  contractionMrrEurCents: number;
  churnedMrrEurCents: number;
  reconciles: boolean;
}

export interface CustomerChurnRate {
  currentMonth: string;
  previousMonth: string;
  churnedCustomers: number;
  startingCustomers: number;
  rate: number | null;
}

export interface CustomerMrrMovementRow {
  customerId: string;
  customerName: string;
  previousMrrEurCents: number;
  currentMrrEurCents: number;
  mrrChangeEurCents: number;
  movement: 'new' | 'expansion' | 'contraction' | 'churn';
}

export interface CustomerMrrMovement {
  currentMonth: string;
  previousMonth: string;
  rows: readonly CustomerMrrMovementRow[];
}

export interface MrrTrend {
  month: string;
  months: readonly { month: string; mrrEurCents: number | null }[];
}

const MAX_TREND_MONTHS = 24;

export interface MrrBreakdownRow {
  dimensionValue: string;
  mrrEurCents: number;
}

export interface MrrBreakdown {
  month: string;
  groupBy: BreakdownDimension;
  totalMrrEurCents: number;
  groupedMrrEurCents: number;
  unassignedMrrEurCents: number;
  reconciles: boolean;
  rows: readonly MrrBreakdownRow[];
}

export interface CountryMrrComparison {
  currentMonth: string;
  previousMonth: string;
  previousMrrEurCents: number;
  currentMrrEurCents: number;
  mrrChangeEurCents: number;
  missingDimensions: boolean;
  rows: readonly {
    country: string | null;
    previousMrrEurCents: number;
    currentMrrEurCents: number;
    mrrChangeEurCents: number;
  }[];
}

export interface CustomerCountryContributions {
  country: string | null;
  currentMonth: string;
  previousMonth: string;
  previousMrrEurCents: number;
  currentMrrEurCents: number;
  mrrChangeEurCents: number;
  rows: Omit<CustomerMrrMovementRow, 'movement'>[];
  largestLosses: Omit<CustomerMrrMovementRow, 'movement'>[];
  positiveOffsetsEurCents: number;
  remainingNetMovementEurCents: number;
}

export interface MrrBreakdownChart {
  chartType: 'bar';
  title: string;
  xField: 'dimensionValue';
  yField: 'mrrEurCents';
  data: readonly MrrBreakdownRow[];
  sourceEvidenceId: string;
}

export interface TrustedMrrServiceOptions {
  now?: () => string;
  nextEvidenceId?: (prefix: 'metric' | 'calculation') => string;
}

type ValidatedRequest = { month: string; filters: MetricFilters };
type ValidatedBreakdownRequest = ValidatedRequest & {
  groupBy: BreakdownDimension;
};
type ValidatedCustomerMovementRequest = ValidatedRequest & { limit: number };

export class TrustedMrrService {
  private readonly now: () => string;
  private evidenceSequence = 0;
  private readonly nextEvidenceId: (prefix: 'metric' | 'calculation') => string;

  constructor(
    private readonly repository: SubscriptionMonthRepository,
    options: TrustedMrrServiceOptions = {},
  ) {
    this.now = options.now ?? (() => new Date().toISOString());
    this.nextEvidenceId =
      options.nextEvidenceId ??
      ((prefix) => {
        this.evidenceSequence += 1;
        return `${prefix}_${this.evidenceSequence}`;
      });
  }

  async getMrr(input: unknown): Promise<MetricResult<MrrValue>> {
    const parsed = parseRequest(input);
    if (!parsed.ok) return invalidRequest(parsed.error);

    const data = await this.loadMonth(parsed.value);
    if (!data.ok) return data.result;

    const freshness = data.freshness;
    const value = {
      month: parsed.value.month,
      mrrEurCents: totalMrr(data.rows),
    };
    const evidence = this.metricEvidence(
      value,
      parsed.value.filters,
      freshness,
    );
    return { status: 'ok', value, evidence: [evidence], warnings: [] };
  }

  async compareMrr(input: unknown): Promise<MetricResult<MrrComparison>> {
    const parsed = parseRequest(input);
    if (!parsed.ok) return invalidRequest(parsed.error);

    const previousMonth = previousMonthOf(parsed.value.month);
    const [current, previous] = await Promise.all([
      this.loadMonth(parsed.value),
      this.loadMonth({ month: previousMonth, filters: parsed.value.filters }),
    ]);
    if (!current.ok) return current.result;
    if (!previous.ok) return previous.result;

    const freshness =
      current.freshness < previous.freshness
        ? current.freshness
        : previous.freshness;
    const currentValue = {
      month: parsed.value.month,
      mrrEurCents: totalMrr(current.rows),
    };
    const previousValue = {
      month: previousMonth,
      mrrEurCents: totalMrr(previous.rows),
    };
    const absoluteChangeEurCents =
      currentValue.mrrEurCents - previousValue.mrrEurCents;
    const percentChange =
      previousValue.mrrEurCents === 0
        ? null
        : absoluteChangeEurCents / previousValue.mrrEurCents;
    const warnings =
      percentChange === null ? ['zero_comparison_denominator'] : [];
    const currentEvidence = this.metricEvidence(
      currentValue,
      parsed.value.filters,
      current.freshness,
      sourceRecords(current.rows.filter((row) => row.mrrEurCents > 0)),
    );
    const previousEvidence = this.metricEvidence(
      previousValue,
      parsed.value.filters,
      previous.freshness,
      sourceRecords(previous.rows.filter((row) => row.mrrEurCents > 0)),
    );
    const calculation = this.calculationEvidence(
      'mrr_change = current_mrr - previous_mrr; percent_change = change / previous_mrr',
      [currentEvidence.evidenceId, previousEvidence.evidenceId],
      { absoluteChangeEurCents, percentChange },
      freshness,
      percentChange === null ? 'warning' : 'valid',
    );

    return {
      status: 'ok',
      value: {
        current: currentValue,
        previous: previousValue,
        absoluteChangeEurCents,
        percentChange,
      },
      evidence: [currentEvidence, previousEvidence, calculation],
      warnings,
    };
  }

  /**
   * MRR at the end of each month up to the requested one. A month without
   * complete data has no value, so it is never read as zero.
   */
  async getMrrTrend(input: unknown): Promise<MetricResult<MrrTrend>> {
    const parsed = parseRequest(input);
    if (!parsed.ok) return invalidRequest(parsed.error);
    const { month, filters } = parsed.value;
    if (hasDimensionFilters(filters))
      return invalidRequest('The MRR trend supports only customerIds filters.');
    const [coverage, months, totals] = await Promise.all([
      this.repository.coverage(month),
      this.repository.months(),
      this.repository.monthlyMrr(filters.customerIds),
    ]);
    const mrr = new Map(totals.map((row) => [row.month, row.mrrEurCents]));
    const value: MrrTrend = {
      month,
      months: months
        .filter((item) => item.month <= month)
        .slice(-MAX_TREND_MONTHS)
        .map((item) => ({
          month: item.month,
          mrrEurCents:
            item.status === 'complete' ? (mrr.get(item.month) ?? 0) : null,
        })),
    };
    if (coverage.status !== 'complete' || value.months.length === 0)
      return {
        status: 'data_unavailable',
        evidence: [],
        warnings: [`source_${coverage.status}`],
        error: `Subscription-month source for ${month} is ${coverage.status}.`,
      };
    const evidence: InvestigationEvidence = {
      ...this.metricEvidence(
        { month, mrrEurCents: 0 },
        filters,
        coverage.freshness,
      ),
      sourceRef: `mrr_trend:${month}`,
      scope: {
        month,
        filters,
        metric: 'mrr_trend',
        sourceStatus: 'complete',
        definitionVersion: METRIC_DEFINITION_VERSION,
      },
      content: { ...value },
    };
    return { status: 'ok', value, evidence: [evidence], warnings: [] };
  }

  async getCustomerChurnRate(
    input: unknown,
  ): Promise<MetricResult<CustomerChurnRate>> {
    const parsed = parseRequest(input);
    if (!parsed.ok) return invalidRequest(parsed.error);
    if (hasDimensionFilters(parsed.value.filters))
      return invalidRequest(
        'Customer churn supports only customerIds filters; segment transfers are not churn.',
      );
    const currentMonth = parsed.value.month;
    const previousMonth = previousMonthOf(currentMonth);
    const [previous, current] = await Promise.all([
      this.loadMonth({ month: previousMonth, filters: parsed.value.filters }),
      this.loadMonth(parsed.value),
    ]);
    if (!previous.ok) return previous.result;
    if (!current.ok) return current.result;
    const previousIds = [...customerMrr(previous.rows)]
      .filter(([, amount]) => amount > 0)
      .map(([id]) => id)
      .sort();
    const currentIds = [...customerMrr(current.rows)]
      .filter(([, amount]) => amount > 0)
      .map(([id]) => id)
      .sort();
    const currentSet = new Set(currentIds);
    const churnedCustomers = previousIds.filter(
      (id) => !currentSet.has(id),
    ).length;
    const startingCustomers = previousIds.length;
    const rate =
      startingCustomers === 0 ? null : churnedCustomers / startingCustomers;
    const value = {
      currentMonth,
      previousMonth,
      churnedCustomers,
      startingCustomers,
      rate,
    };
    const freshness =
      current.freshness < previous.freshness
        ? current.freshness
        : previous.freshness;
    const query = (
      month: string,
      activeCustomerIds: string[],
      sourceFreshness: string,
    ): InvestigationEvidence => ({
      evidenceId: this.nextEvidenceId('metric'),
      type: 'metric_query',
      source: 'analytics.subscription_month',
      sourceRef: `customer_churn_cohort:${month}`,
      observedAt: month,
      retrievedAt: this.now(),
      scope: {
        month,
        filters: parsed.value.filters,
        metric: 'customer_churn_cohort',
        sourceStatus: 'complete',
        definitionVersion: METRIC_DEFINITION_VERSION,
      },
      content: {
        month,
        activeCustomerIds,
        activeCustomers: activeCustomerIds.length,
      },
      freshness: sourceFreshness,
      integrity: 'valid',
    });
    const priorEvidence = query(previousMonth, previousIds, previous.freshness);
    const currentEvidence = query(currentMonth, currentIds, current.freshness);
    const calculation = this.calculationEvidence(
      'customer_churn_rate = churned_customers / starting_customers',
      [priorEvidence.evidenceId, currentEvidence.evidenceId],
      value,
      freshness,
      rate === null ? 'warning' : 'valid',
    );
    return {
      status: 'ok',
      value,
      evidence: [priorEvidence, currentEvidence, calculation],
      warnings: rate === null ? ['zero_customer_churn_denominator'] : [],
    };
  }

  async getMrrMovement(input: unknown): Promise<MetricResult<MrrMovement>> {
    const parsed = parseRequest(input);
    if (!parsed.ok) return invalidRequest(parsed.error);
    if (hasDimensionFilters(parsed.value.filters))
      return invalidRequest(
        'MRR movement supports only customerIds filters; segment transfers are not lifecycle movement.',
      );

    const previousMonth = previousMonthOf(parsed.value.month);
    const [current, previous] = await Promise.all([
      this.loadMonth(parsed.value),
      this.loadMonth({ month: previousMonth, filters: parsed.value.filters }),
    ]);
    if (!current.ok) return current.result;
    if (!previous.ok) return previous.result;

    const freshness =
      current.freshness < previous.freshness
        ? current.freshness
        : previous.freshness;
    const movement = calculateMovement(
      previous.rows,
      current.rows,
      previousMonth,
      parsed.value.month,
    );
    const priorEvidence = this.metricEvidence(
      { month: previousMonth, mrrEurCents: movement.priorMrrEurCents },
      parsed.value.filters,
      previous.freshness,
    );
    const currentEvidence = this.metricEvidence(
      { month: parsed.value.month, mrrEurCents: movement.currentMrrEurCents },
      parsed.value.filters,
      current.freshness,
    );
    const integrity = movement.reconciles ? 'valid' : 'invalid';
    const reconciliation = this.calculationEvidence(
      'current = prior + new + expansion - contraction - churned',
      [priorEvidence.evidenceId, currentEvidence.evidenceId],
      movement,
      freshness,
      integrity,
    );
    return {
      status: 'ok',
      value: movement,
      evidence: [priorEvidence, currentEvidence, reconciliation],
      warnings: movement.reconciles ? [] : ['mrr_movement_does_not_reconcile'],
    };
  }

  async getCustomerMrrMovement(
    input: unknown,
  ): Promise<MetricResult<CustomerMrrMovement>> {
    const parsed = parseCustomerMovementRequest(input);
    if (!parsed.ok) return invalidRequest(parsed.error);
    if (hasDimensionFilters(parsed.value.filters))
      return invalidRequest(
        'Customer MRR movement supports only customerIds filters; segment transfers are not lifecycle movement.',
      );

    const previousMonth = previousMonthOf(parsed.value.month);
    const [current, previous] = await Promise.all([
      this.loadMonth(parsed.value),
      this.loadMonth({ month: previousMonth, filters: parsed.value.filters }),
    ]);
    if (!current.ok) return current.result;
    if (!previous.ok) return previous.result;

    const value: CustomerMrrMovement = {
      currentMonth: parsed.value.month,
      previousMonth,
      rows: calculateCustomerMovements(previous.rows, current.rows).slice(
        0,
        parsed.value.limit,
      ),
    };
    const ranked = new Set(value.rows.map((row) => row.customerId));
    const freshness =
      current.freshness < previous.freshness
        ? current.freshness
        : previous.freshness;
    const evidence: InvestigationEvidence = {
      evidenceId: this.nextEvidenceId('metric'),
      type: 'metric_query',
      source: 'analytics.subscription_month',
      sourceRef: `mrr_movement:${parsed.value.month}:customers`,
      observedAt: parsed.value.month,
      retrievedAt: this.now(),
      scope: {
        month: parsed.value.month,
        filters: parsed.value.filters,
        limit: parsed.value.limit,
        metric: 'customer_mrr_movement',
        sourceStatus: 'complete',
        definitionVersion: METRIC_DEFINITION_VERSION,
      },
      content: {
        ...value,
        records: sourceRecords(
          [...current.rows, ...previous.rows].filter((row) =>
            ranked.has(row.customerId),
          ),
        ),
      },
      freshness,
      integrity: 'valid',
    };
    return { status: 'ok', value, evidence: [evidence], warnings: [] };
  }

  async breakdownMrr(input: unknown): Promise<MetricResult<MrrBreakdown>> {
    const parsed = parseBreakdownRequest(input);
    if (!parsed.ok) return invalidRequest(parsed.error);

    const data = await this.loadMonth(parsed.value);
    if (!data.ok) return data.result;

    const freshness = data.freshness;
    const breakdown = calculateBreakdown(data.rows, parsed.value);
    const integrity: InvestigationEvidence['integrity'] = breakdown.reconciles
      ? 'valid'
      : 'warning';
    const evidence: InvestigationEvidence = {
      evidenceId: this.nextEvidenceId('metric'),
      type: 'metric_query',
      source: 'analytics.subscription_month',
      sourceRef: `mrr:${parsed.value.month}:by:${parsed.value.groupBy}`,
      observedAt: parsed.value.month,
      retrievedAt: this.now(),
      scope: {
        month: parsed.value.month,
        filters: parsed.value.filters,
        groupBy: parsed.value.groupBy,
        metric: 'mrr',
        sourceStatus: 'complete',
        definitionVersion: METRIC_DEFINITION_VERSION,
      },
      content: { ...breakdown },
      freshness,
      integrity,
    };
    return {
      status: 'ok',
      value: breakdown,
      evidence: [evidence],
      warnings: breakdown.reconciles ? [] : ['missing_breakdown_dimension'],
    };
  }

  async compareCountryMrr(
    input: unknown,
  ): Promise<MetricResult<CountryMrrComparison>> {
    const parsed = parseRequest(input);
    if (!parsed.ok) return invalidRequest(parsed.error);
    const previous = await this.breakdownMrr({
      ...parsed.value,
      month: previousMonthOf(parsed.value.month),
      groupBy: 'country',
    });
    if (previous.status !== 'ok' || !previous.value)
      return { ...previous, value: undefined };
    const current = await this.breakdownMrr({
      ...parsed.value,
      groupBy: 'country',
    });
    const evidence = [...previous.evidence, ...current.evidence];
    const warnings = [...new Set([...previous.warnings, ...current.warnings])];
    if (current.status !== 'ok' || !current.value)
      return {
        status: current.status,
        evidence,
        warnings,
        error: current.error,
      };
    const before = new Map(
      previous.value.rows.map((row) => [row.dimensionValue, row.mrrEurCents]),
    );
    const after = new Map(
      current.value.rows.map((row) => [row.dimensionValue, row.mrrEurCents]),
    );
    const rows: CountryMrrComparison['rows'][number][] = [
      ...new Set([...before.keys(), ...after.keys()]),
    ].map((country) => {
      const previousMrrEurCents = before.get(country) ?? 0;
      const currentMrrEurCents = after.get(country) ?? 0;
      return {
        country,
        previousMrrEurCents,
        currentMrrEurCents,
        mrrChangeEurCents: currentMrrEurCents - previousMrrEurCents,
      };
    });
    const missingDimensions =
      !current.value.reconciles || !previous.value.reconciles;
    if (missingDimensions)
      rows.push({
        country: null,
        previousMrrEurCents: previous.value.unassignedMrrEurCents,
        currentMrrEurCents: current.value.unassignedMrrEurCents,
        mrrChangeEurCents:
          current.value.unassignedMrrEurCents -
          previous.value.unassignedMrrEurCents,
      });
    rows.sort(
      (a, b) =>
        a.mrrChangeEurCents - b.mrrChangeEurCents ||
        (a.country ?? '').localeCompare(b.country ?? ''),
    );
    const value: CountryMrrComparison = {
      currentMonth: current.value.month,
      previousMonth: previous.value.month,
      previousMrrEurCents: previous.value.totalMrrEurCents,
      currentMrrEurCents: current.value.totalMrrEurCents,
      mrrChangeEurCents:
        current.value.totalMrrEurCents - previous.value.totalMrrEurCents,
      missingDimensions,
      rows,
    };
    const reconciles =
      sum(rows.map((row) => row.previousMrrEurCents)) ===
        value.previousMrrEurCents &&
      sum(rows.map((row) => row.currentMrrEurCents)) ===
        value.currentMrrEurCents &&
      sum(rows.map((row) => row.mrrChangeEurCents)) === value.mrrChangeEurCents;
    const calculation = this.calculationEvidence(
      'country_change = current_country_mrr - previous_country_mrr; includes explicit unassigned MRR',
      evidence.map((item) => item.evidenceId),
      value,
      evidence.map((item) => item.freshness).sort()[0]!,
      reconciles ? (missingDimensions ? 'warning' : 'valid') : 'invalid',
    );
    return {
      status: 'ok',
      value,
      evidence: [...evidence, calculation],
      warnings,
    };
  }

  async getCustomerCountryContributions(
    input: unknown,
  ): Promise<MetricResult<CustomerCountryContributions>> {
    if (
      !isRecord(input) ||
      !hasOnlyKeys(input, ['month', 'filters', 'country']) ||
      !(
        input.country === null ||
        (typeof input.country === 'string' && input.country.trim().length > 0)
      )
    )
      return invalidRequest('A country or explicit null country is required.');
    const parsed = parseRequest({ month: input.month, filters: input.filters });
    if (!parsed.ok) return invalidRequest(parsed.error);
    if (Object.keys(parsed.value.filters).some((key) => key !== 'customerIds'))
      return invalidRequest('Only inherited customer scope is supported.');
    const country = input.country;
    const previousMonth = previousMonthOf(parsed.value.month);
    const previous = await this.loadMonth({
      month: previousMonth,
      filters: parsed.value.filters,
    });
    if (!previous.ok) return previous.result;
    const current = await this.loadMonth(parsed.value);
    if (!current.ok) return current.result;
    const inCountry = (row: SubscriptionMonthRecord) =>
      country === null ? row.country.trim() === '' : row.country === country;
    const before = customerMrr(previous.rows.filter(inCountry));
    const after = customerMrr(current.rows.filter(inCountry));
    const names = customerNames(previous.rows, current.rows);
    const rows = [...new Set([...before.keys(), ...after.keys()])]
      .map((customerId) => ({
        customerId,
        customerName: names.get(customerId)!,
        previousMrrEurCents: before.get(customerId) ?? 0,
        currentMrrEurCents: after.get(customerId) ?? 0,
        mrrChangeEurCents:
          (after.get(customerId) ?? 0) - (before.get(customerId) ?? 0),
      }))
      .sort(
        (a, b) =>
          a.mrrChangeEurCents - b.mrrChangeEurCents ||
          a.customerId.localeCompare(b.customerId),
      );
    const largestLosses = rows
      .filter((row) => row.mrrChangeEurCents < 0)
      .slice(0, 5);
    const previousMrrEurCents = sum(before.values());
    const currentMrrEurCents = sum(after.values());
    const mrrChangeEurCents = currentMrrEurCents - previousMrrEurCents;
    const positiveOffsetsEurCents = sum(
      rows
        .filter((row) => row.mrrChangeEurCents > 0)
        .map((row) => row.mrrChangeEurCents),
    );
    const value = {
      country,
      currentMonth: parsed.value.month,
      previousMonth,
      previousMrrEurCents,
      currentMrrEurCents,
      mrrChangeEurCents,
      rows,
      largestLosses,
      positiveOffsetsEurCents,
      remainingNetMovementEurCents:
        mrrChangeEurCents -
        positiveOffsetsEurCents -
        sum(largestLosses.map((row) => row.mrrChangeEurCents)),
    };
    const reconciles =
      [
        previousMrrEurCents,
        currentMrrEurCents,
        mrrChangeEurCents,
        positiveOffsetsEurCents,
        value.remainingNetMovementEurCents,
      ].every(Number.isSafeInteger) &&
      rows.every((row) =>
        [
          row.previousMrrEurCents,
          row.currentMrrEurCents,
          row.mrrChangeEurCents,
        ].every(Number.isSafeInteger),
      ) &&
      sum(rows.map((row) => row.previousMrrEurCents)) === previousMrrEurCents &&
      sum(rows.map((row) => row.currentMrrEurCents)) === currentMrrEurCents &&
      sum(rows.map((row) => row.mrrChangeEurCents)) === mrrChangeEurCents;
    const freshness =
      current.freshness < previous.freshness
        ? current.freshness
        : previous.freshness;
    const queries = [previousMonth, parsed.value.month].map(
      (month, index): InvestigationEvidence => ({
        ...this.metricEvidence(
          {
            month,
            mrrEurCents: index === 0 ? previousMrrEurCents : currentMrrEurCents,
          },
          parsed.value.filters,
          index === 0 ? previous.freshness : current.freshness,
        ),
        sourceRef: `mrr:${month}:country_customers`,
        scope: {
          month,
          filters: parsed.value.filters,
          country,
          metric: 'customer_country_mrr',
          sourceStatus: 'complete',
          definitionVersion: METRIC_DEFINITION_VERSION,
        },
        content: {
          month,
          country,
          rows: rows.map((row) => ({
            customerId: row.customerId,
            customerName: row.customerName,
            mrrEurCents:
              index === 0 ? row.previousMrrEurCents : row.currentMrrEurCents,
          })),
          mrrEurCents: index === 0 ? previousMrrEurCents : currentMrrEurCents,
        },
      }),
    );
    return {
      status: 'ok',
      value,
      evidence: [
        ...queries,
        this.calculationEvidence(
          'customer_country_change = current - previous; net = largest_losses + positive_offsets + remainder',
          queries.map((item) => item.evidenceId),
          value,
          freshness,
          reconciles ? 'valid' : 'invalid',
        ),
      ],
      warnings: reconciles
        ? []
        : ['customer_country_contributions_not_reconciled'],
    };
  }

  async createMrrBreakdownChart(
    input: unknown,
  ): Promise<MetricResult<MrrBreakdownChart>> {
    const breakdown = await this.breakdownMrr(input);
    if (breakdown.status !== 'ok' || !breakdown.value) {
      return {
        status: breakdown.status,
        evidence: breakdown.evidence,
        warnings: breakdown.warnings,
        error: breakdown.error,
      };
    }

    const sourceEvidence = breakdown.evidence[0];
    if (!sourceEvidence)
      return invalidRequest('Breakdown evidence is unavailable.');
    const freshness =
      breakdown.evidence[0]?.freshness ?? (await this.repository.freshness());
    const chart: MrrBreakdownChart = {
      chartType: 'bar',
      title: `MRR by ${breakdown.value.groupBy} for ${breakdown.value.month}`,
      xField: 'dimensionValue',
      yField: 'mrrEurCents',
      data: breakdown.value.rows,
      sourceEvidenceId: sourceEvidence.evidenceId,
    };
    const chartEvidence = this.calculationEvidence(
      'chart.data = mrr_breakdown.rows',
      [sourceEvidence.evidenceId],
      chart,
      freshness,
      sourceEvidence.integrity,
    );
    return {
      status: 'ok',
      value: chart,
      evidence: [...breakdown.evidence, chartEvidence],
      warnings: breakdown.warnings,
    };
  }

  private async loadMonth(
    request: ValidatedRequest,
  ): Promise<
    | { ok: true; rows: readonly SubscriptionMonthRecord[]; freshness: string }
    | { ok: false; result: MetricResult<never> }
  > {
    const coverage = await this.repository.coverage(request.month);
    if (coverage.status !== 'complete') {
      const warning = `source_${coverage.status}`;
      return {
        ok: false,
        result: {
          status: 'data_unavailable',
          evidence: [
            {
              evidenceId: this.nextEvidenceId('metric'),
              type: 'metric_query',
              source: 'analytics.subscription_month_coverage',
              sourceRef: `coverage:${request.month}`,
              observedAt: request.month,
              retrievedAt: this.now(),
              scope: {
                month: request.month,
                filters: request.filters,
                metric: 'source_coverage',
                sourceStatus: coverage.status,
              },
              content: {
                month: request.month,
                sourceStatus: coverage.status,
                absenceConfirmed: false,
              },
              freshness: coverage.freshness,
              integrity: 'warning',
            },
          ],
          warnings: [warning],
          error: `Subscription-month source for ${request.month} is ${coverage.status}.`,
        },
      };
    }
    const rows = await this.repository.getMonth(request.month);
    return {
      ok: true,
      rows: rows.filter((row) => matchesFilters(row, request.filters)),
      freshness: coverage.freshness,
    };
  }

  private metricEvidence(
    value: MrrValue,
    filters: MetricFilters,
    freshness: string,
    records?: readonly SourceRecord[],
  ): InvestigationEvidence {
    return {
      evidenceId: this.nextEvidenceId('metric'),
      type: 'metric_query',
      source: 'analytics.subscription_month',
      sourceRef: `mrr:${value.month}`,
      observedAt: value.month,
      retrievedAt: this.now(),
      scope: {
        month: value.month,
        filters,
        metric: 'mrr',
        sourceStatus: 'complete',
        definitionVersion: METRIC_DEFINITION_VERSION,
      },
      content: { ...value, ...(records ? { records } : {}) },
      freshness,
      integrity: 'valid',
    };
  }

  private calculationEvidence(
    formula: string,
    inputEvidenceIds: readonly string[],
    content: object,
    freshness: string,
    integrity: InvestigationEvidence['integrity'],
  ): InvestigationEvidence {
    return {
      evidenceId: this.nextEvidenceId('calculation'),
      type: 'calculation',
      source: 'trusted_mrr_service',
      sourceRef: 'mrr_calculation',
      observedAt: this.now(),
      retrievedAt: this.now(),
      scope: { definitionVersion: METRIC_DEFINITION_VERSION },
      content: { formula, inputEvidenceIds, ...content },
      freshness,
      integrity,
    };
  }
}

function parseRequest(
  input: unknown,
): { ok: true; value: ValidatedRequest } | { ok: false; error: string } {
  if (!isRecord(input))
    return { ok: false, error: 'Request must be an object.' };
  if (!hasOnlyKeys(input, ['month', 'filters']))
    return { ok: false, error: 'Request includes an unknown field.' };
  if (typeof input.month !== 'string' || !isCalendarMonth(input.month)) {
    return {
      ok: false,
      error:
        'month must be the first UTC day of a calendar month (YYYY-MM-01).',
    };
  }
  const filters = parseFilters(input.filters);
  if (!filters.ok) return filters;
  return { ok: true, value: { month: input.month, filters: filters.value } };
}

function parseBreakdownRequest(
  input: unknown,
):
  | { ok: true; value: ValidatedBreakdownRequest }
  | { ok: false; error: string } {
  if (!isRecord(input))
    return { ok: false, error: 'Request must be an object.' };
  if (!hasOnlyKeys(input, ['month', 'filters', 'groupBy'])) {
    return { ok: false, error: 'Request includes an unknown field.' };
  }
  const request = parseRequest({ month: input.month, filters: input.filters });
  if (!request.ok) return request;
  if (
    typeof input.groupBy !== 'string' ||
    !FILTER_FIELDS.includes(input.groupBy as FilterField)
  ) {
    return {
      ok: false,
      error: 'groupBy must be an allowed MRR dimension.',
    };
  }
  return {
    ok: true,
    value: { ...request.value, groupBy: input.groupBy as BreakdownDimension },
  };
}

function parseCustomerMovementRequest(
  input: unknown,
):
  | { ok: true; value: ValidatedCustomerMovementRequest }
  | { ok: false; error: string } {
  if (!isRecord(input))
    return { ok: false, error: 'Request must be an object.' };
  if (!hasOnlyKeys(input, ['month', 'filters', 'limit'])) {
    return { ok: false, error: 'Request includes an unknown field.' };
  }
  const request = parseRequest({ month: input.month, filters: input.filters });
  if (!request.ok) return request;
  if (
    input.limit !== undefined &&
    (typeof input.limit !== 'number' ||
      !Number.isInteger(input.limit) ||
      input.limit < 1 ||
      input.limit > 100)
  ) {
    return {
      ok: false,
      error: 'limit must be an integer from 1 to 100.',
    };
  }
  return {
    ok: true,
    value: {
      ...request.value,
      limit: input.limit === undefined ? 10 : input.limit,
    },
  };
}

function parseFilters(
  input: unknown,
): { ok: true; value: MetricFilters } | { ok: false; error: string } {
  if (input === undefined) return { ok: true, value: {} };
  if (
    !isRecord(input) ||
    !hasOnlyKeys(input, [...FILTER_FIELDS, 'customerIds'])
  ) {
    return { ok: false, error: 'filters contains an unsupported field.' };
  }
  for (const field of FILTER_FIELDS) {
    if (
      input[field] !== undefined &&
      (typeof input[field] !== 'string' || input[field].trim() === '')
    ) {
      return {
        ok: false,
        error: `filters.${field} must be a non-empty string.`,
      };
    }
  }
  if (
    input.customerIds !== undefined &&
    (!Array.isArray(input.customerIds) ||
      input.customerIds.length === 0 ||
      input.customerIds.some(
        (customerId) =>
          typeof customerId !== 'string' || customerId.trim() === '',
      ))
  ) {
    return {
      ok: false,
      error: 'filters.customerIds must be a non-empty list of customer IDs.',
    };
  }
  return { ok: true, value: input };
}

function hasDimensionFilters(filters: MetricFilters): boolean {
  return FILTER_FIELDS.some((field) => filters[field] !== undefined);
}

function calculateMovement(
  previousRows: readonly SubscriptionMonthRecord[],
  currentRows: readonly SubscriptionMonthRecord[],
  previousMonth: string,
  currentMonth: string,
): MrrMovement {
  const previous = customerMrr(previousRows);
  const current = customerMrr(currentRows);
  const customerIds = new Set([...previous.keys(), ...current.keys()]);
  let newMrrEurCents = 0;
  let expansionMrrEurCents = 0;
  let contractionMrrEurCents = 0;
  let churnedMrrEurCents = 0;
  for (const customerId of customerIds) {
    const prior = previous.get(customerId) ?? 0;
    const now = current.get(customerId) ?? 0;
    if (prior === 0 && now > 0) newMrrEurCents += now;
    else if (prior > 0 && now > prior) expansionMrrEurCents += now - prior;
    else if (prior > 0 && now > 0 && now < prior)
      contractionMrrEurCents += prior - now;
    else if (prior > 0 && now === 0) churnedMrrEurCents += prior;
  }
  const priorMrrEurCents = sum(previous.values());
  const currentMrrEurCents = sum(current.values());
  const reconciles =
    currentMrrEurCents ===
    priorMrrEurCents +
      newMrrEurCents +
      expansionMrrEurCents -
      contractionMrrEurCents -
      churnedMrrEurCents;
  return {
    currentMonth,
    previousMonth,
    priorMrrEurCents,
    currentMrrEurCents,
    newMrrEurCents,
    expansionMrrEurCents,
    contractionMrrEurCents,
    churnedMrrEurCents,
    reconciles,
  };
}

function calculateCustomerMovements(
  previousRows: readonly SubscriptionMonthRecord[],
  currentRows: readonly SubscriptionMonthRecord[],
): readonly CustomerMrrMovementRow[] {
  const previous = customerMrr(previousRows);
  const current = customerMrr(currentRows);
  const names = customerNames(previousRows, currentRows);
  const customerIds = new Set([...previous.keys(), ...current.keys()]);
  const movements: CustomerMrrMovementRow[] = [];
  for (const customerId of customerIds) {
    const previousMrrEurCents = previous.get(customerId) ?? 0;
    const currentMrrEurCents = current.get(customerId) ?? 0;
    if (previousMrrEurCents === currentMrrEurCents) continue;
    const movement =
      previousMrrEurCents === 0
        ? 'new'
        : currentMrrEurCents === 0
          ? 'churn'
          : currentMrrEurCents > previousMrrEurCents
            ? 'expansion'
            : 'contraction';
    movements.push({
      customerId,
      customerName: names.get(customerId)!,
      previousMrrEurCents,
      currentMrrEurCents,
      mrrChangeEurCents: currentMrrEurCents - previousMrrEurCents,
      movement,
    });
  }
  return movements.sort((left, right) => {
    if (left.mrrChangeEurCents !== right.mrrChangeEurCents) {
      return left.mrrChangeEurCents - right.mrrChangeEurCents;
    }
    return left.customerId < right.customerId
      ? -1
      : left.customerId > right.customerId
        ? 1
        : 0;
  });
}

/** The name of each customer, from the current month when it has one. */
function customerNames(
  previous: readonly SubscriptionMonthRecord[],
  current: readonly SubscriptionMonthRecord[],
): Map<string, string> {
  return new Map(
    [...previous, ...current].map((row) => [row.customerId, row.customerName]),
  );
}

type SourceRecord = Pick<
  SubscriptionMonthRecord,
  | 'month'
  | 'subscriptionId'
  | 'customerId'
  | 'customerName'
  | 'mrrEurCents'
  | 'cancelledAt'
>;

/** The rows a figure was added up from, largest first, kept with its evidence. */
function sourceRecords(
  rows: readonly SubscriptionMonthRecord[],
): SourceRecord[] {
  return rows
    .map((row) => ({
      month: row.month,
      subscriptionId: row.subscriptionId,
      customerId: row.customerId,
      customerName: row.customerName,
      mrrEurCents: row.mrrEurCents,
      cancelledAt: row.cancelledAt,
    }))
    .sort(
      (a, b) =>
        b.mrrEurCents - a.mrrEurCents ||
        a.month.localeCompare(b.month) ||
        a.subscriptionId.localeCompare(b.subscriptionId),
    );
}

function customerMrr(
  rows: readonly SubscriptionMonthRecord[],
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.isActiveAtMonthEnd)
      totals.set(
        row.customerId,
        (totals.get(row.customerId) ?? 0) + row.mrrEurCents,
      );
    else if (!totals.has(row.customerId)) totals.set(row.customerId, 0);
  }
  return totals;
}

function totalMrr(rows: readonly SubscriptionMonthRecord[]): number {
  return sum(customerMrr(rows).values());
}

function calculateBreakdown(
  rows: readonly SubscriptionMonthRecord[],
  request: ValidatedBreakdownRequest,
): MrrBreakdown {
  const totals = new Map<string, number>();
  let unassignedMrrEurCents = 0;
  for (const row of rows) {
    if (!row.isActiveAtMonthEnd) continue;
    const dimensionValue = row[request.groupBy];
    if (dimensionValue.trim() === '') {
      unassignedMrrEurCents += row.mrrEurCents;
      continue;
    }
    totals.set(
      dimensionValue,
      (totals.get(dimensionValue) ?? 0) + row.mrrEurCents,
    );
  }
  const rowsByValue = [...totals].map(([dimensionValue, mrrEurCents]) => ({
    dimensionValue,
    mrrEurCents,
  }));
  rowsByValue.sort((left, right) => {
    if (right.mrrEurCents !== left.mrrEurCents)
      return right.mrrEurCents - left.mrrEurCents;
    return left.dimensionValue < right.dimensionValue
      ? -1
      : left.dimensionValue > right.dimensionValue
        ? 1
        : 0;
  });
  const groupedMrrEurCents = sum(totals.values());
  const totalMrrEurCents = totalMrr(rows);
  return {
    month: request.month,
    groupBy: request.groupBy,
    totalMrrEurCents,
    groupedMrrEurCents,
    unassignedMrrEurCents,
    reconciles: totalMrrEurCents === groupedMrrEurCents,
    rows: rowsByValue,
  };
}

function matchesFilters(
  row: SubscriptionMonthRecord,
  filters: MetricFilters,
): boolean {
  return (
    (!filters.plan || row.plan === filters.plan) &&
    (!filters.country || row.country === filters.country) &&
    (!filters.region || row.region === filters.region) &&
    (!filters.industry || row.industry === filters.industry) &&
    (!filters.companySize || row.companySize === filters.companySize) &&
    (!filters.customerIds || filters.customerIds.includes(row.customerId))
  );
}

function invalidRequest<T>(error: string): MetricResult<T> {
  return { status: 'invalid_request', evidence: [], warnings: [], error };
}

function sum(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

/** Chart geometry is derived only from a reconciled retained movement, in integer cents. */
export function createRetainedMrrWaterfall(
  input: unknown,
  sourceEvidenceId: string,
) {
  if (!input || typeof input !== 'object' || !sourceEvidenceId)
    return undefined;
  const row = input as Record<string, unknown>;
  const keys = [
    'priorMrrEurCents',
    'newMrrEurCents',
    'expansionMrrEurCents',
    'contractionMrrEurCents',
    'churnedMrrEurCents',
    'currentMrrEurCents',
  ] as const;
  if (
    row.reconciles !== true ||
    keys.some(
      (key) => !Number.isSafeInteger(row[key]) || (row[key] as number) < 0,
    )
  )
    return undefined;
  const [prior, added, expansion, contraction, churn, current] = keys.map(
    (key) => row[key] as number,
  ) as [number, number, number, number, number, number];
  if (prior + added + expansion - contraction - churn !== current)
    return undefined;
  let total = prior;
  const data = [
    {
      label: 'Previous MRR',
      startEurCents: 0,
      endEurCents: prior,
      valueEurCents: prior,
    },
  ];
  for (const [label, value] of [
    ['New', added],
    ['Expansion', expansion],
    ['Contraction', -contraction],
    ['Churn', -churn],
  ] as const) {
    const start = total;
    total += value;
    data.push({
      label,
      startEurCents: start,
      endEurCents: total,
      valueEurCents: value,
    });
  }
  data.push({
    label: 'Current MRR',
    startEurCents: 0,
    endEurCents: current,
    valueEurCents: current,
  });
  if (data.some((item) => !Number.isSafeInteger(item.endEurCents)))
    return undefined;
  return { sourceEvidenceId, changeEurCents: current - prior, data };
}
