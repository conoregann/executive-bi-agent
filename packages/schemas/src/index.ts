import { z } from 'zod';

import { calendarMonthPattern, previousMonthOf } from './values.js';

export {
  formatEur,
  hasOnlyKeys,
  isCalendarMonth,
  isIsoTimestamp,
  isRecord,
  nextMonthOf,
  previousMonthOf,
} from './values.js';

const calendarMonth = z.string().regex(calendarMonthPattern);
const opaqueIdentifier = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/u);
const customerIds = z
  .array(z.string().trim().min(1))
  .min(1)
  .max(50)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    'Customer IDs must be unique.',
  );

/** The questions about reasons that other sources can answer. */
const crossSourceQuestionSchema = z.enum([
  'Investigate revenue losses across sources',
  'Did those accounts have support escalations or declining usage?',
  'What evidence supports a pricing-related explanation?',
]);

export const mrrDeclineRequestSchema = z
  .object({
    investigationId: opaqueIdentifier,
    month: calendarMonth,
    permittedCustomerIds: customerIds.optional(),
  })
  .strict();

const investigationPlanSchema = z
  .object({
    investigationId: opaqueIdentifier,
    steps: z.union([
      z.tuple([
        z.literal('compare_mrr'),
        z.literal('get_mrr_movement'),
        z.literal('get_customer_mrr_movement'),
        z.literal('breakdown_mrr_by_plan'),
        z.literal('get_mrr_trend'),
        z.literal('search_company_knowledge'),
      ]),
      // Investigations saved before the trend was added.
      z.tuple([
        z.literal('compare_mrr'),
        z.literal('get_mrr_movement'),
        z.literal('get_customer_mrr_movement'),
        z.literal('breakdown_mrr_by_plan'),
        z.literal('search_company_knowledge'),
      ]),
    ]),
    maximumToolCalls: z.number().int().positive(),
  })
  .strict()
  .refine(
    (plan) => plan.maximumToolCalls === plan.steps.length,
    'A plan allows one tool call for each step.',
  );

const evidenceId = z.string().min(1);

/**
 * Evidence roles name the item behind each part of an answer. They are stored
 * when an investigation completes; blocked records have none.
 */
export const mrrEvidenceRolesSchema = z
  .object({
    currentMrr: evidenceId,
    previousMrr: evidenceId,
    change: evidenceId,
    movement: evidenceId,
    customerMovement: evidenceId,
    planBreakdown: evidenceId.optional(),
    trend: evidenceId.optional(),
    documents: z.array(evidenceId),
  })
  .strict();
export const comparisonEvidenceRolesSchema = z
  .object({
    previous: evidenceId,
    current: evidenceId,
    calculation: evidenceId,
  })
  .strict();
export type MrrEvidenceRoles = z.infer<typeof mrrEvidenceRolesSchema>;
export type ComparisonEvidenceRoles = z.infer<
  typeof comparisonEvidenceRolesSchema
>;

export const mrrDeclineRecordSchema = z
  .object({
    investigationId: opaqueIdentifier,
    kind: z.literal('mrr_decline'),
    month: calendarMonth,
    permittedCustomerIds: z.array(z.string().min(1)),
    plan: investigationPlanSchema,
    status: z.enum(['completed', 'blocked']),
    evidenceIds: z.array(z.string().min(1)),
    evidenceRoles: mrrEvidenceRolesSchema.optional(),
    warnings: z.array(z.string().min(1)),
    driverCustomerIds: z.array(z.string().min(1)),
  })
  .strict();

export const investigationEvidenceSchema = z
  .object({
    evidenceId: z.string().min(1),
    type: z.enum(['metric_query', 'calculation', 'document_chunk']),
    source: z.string().min(1),
    sourceRef: z.string().min(1),
    observedAt: z.union([calendarMonth, z.string().datetime()]),
    retrievedAt: z.string().datetime(),
    scope: z.record(z.string(), z.unknown()),
    content: z.record(z.string(), z.unknown()),
    freshness: z.string().datetime(),
    integrity: z.enum(['valid', 'warning', 'invalid']),
  })
  .strict();
/** The one evidence shape, from the tool that produces it to the answer. */
export type InvestigationEvidence = z.infer<typeof investigationEvidenceSchema>;

export type MrrDeclineApiRequest = z.infer<typeof mrrDeclineRequestSchema>;

const answerClaimSchema = z
  .object({
    classification: z.enum(['observed_fact', 'calculated_delta', 'context']),
    text: z.string().min(1),
    evidenceIds: z.array(z.string().min(1)).min(1),
  })
  .strict();

export const mrrPlanChartSchema = z
  .object({
    chartType: z.literal('bar'),
    month: calendarMonth,
    permittedCustomerIds: z.array(z.string().min(1)),
    sourceEvidenceId: z.string().min(1),
    reconciles: z.boolean(),
    unassignedMrrEurCents: z.number().int().nonnegative().safe(),
    data: z.array(
      z
        .object({
          dimensionValue: z.string().min(1),
          mrrEurCents: z.number().int().nonnegative().safe(),
        })
        .strict(),
    ),
  })
  .strict()
  .refine(
    (chart) =>
      new Set(chart.data.map((row) => row.dimensionValue)).size ===
        chart.data.length &&
      chart.reconciles === (chart.unassignedMrrEurCents === 0),
    'Chart rows must be unique and reconciliation must match unassigned MRR.',
  );

export const mrrWaterfallSchema = z
  .object({
    sourceEvidenceId: z.string().min(1),
    changeEurCents: z.number().int().safe(),
    data: z
      .array(
        z
          .object({
            label: z.string(),
            startEurCents: z.number().int().safe(),
            endEurCents: z.number().int().safe(),
            valueEurCents: z.number().int().safe(),
          })
          .strict(),
      )
      .length(6),
  })
  .strict();

export const mrrTrendSchema = z
  .object({
    sourceEvidenceId: z.string().min(1),
    /** Consecutive months, oldest first; `null` where data is incomplete. */
    data: z
      .array(
        z
          .object({
            month: calendarMonth,
            mrrEurCents: z.number().int().nonnegative().safe().nullable(),
          })
          .strict(),
      )
      .min(2)
      .max(24)
      .refine(
        (data) =>
          data.every(
            (point, index) =>
              index === 0 ||
              previousMonthOf(point.month) === data[index - 1]!.month,
          ),
        'Trend months must be consecutive.',
      ),
  })
  .strict();

export const investigationAnswerSchema = z
  .object({
    investigationId: opaqueIdentifier,
    scope: z
      .object({
        month: calendarMonth,
        comparison: z.literal('previous_period'),
        permittedCustomerIds: z.array(z.string().min(1)),
      })
      .strict(),
    answer: answerClaimSchema.extend({
      classification: z.literal('calculated_delta'),
    }),
    /** The totals behind the change, and the largest loss. */
    summary: answerClaimSchema.extend({
      classification: z.literal('observed_fact'),
    }),
    drivers: z.array(
      answerClaimSchema.extend({
        classification: z.literal('observed_fact'),
        customerId: z.string().min(1),
        /** Missing from evidence saved before names were kept. */
        customerName: z.string().min(1).optional(),
        /** `churn` means no MRR at month end, not a recorded cancellation. */
        movement: z.enum(['churn', 'contraction']),
        previousMrrEurCents: z.number().int().positive().safe(),
        mrrChangeEurCents: z.number().int().negative().safe(),
      }),
    ),
    /** Questions the evidence leaves open, in plain words. */
    unknowns: z.array(z.string().min(1)),
    context: z.array(
      answerClaimSchema.extend({ classification: z.literal('context') }),
    ),
    limitations: z.array(z.string().min(1)),
    evidence: z
      .array(
        z
          .object({
            evidenceId: z.string().min(1),
            sourceRef: z.string().min(1),
            type: z.enum(['metric_query', 'calculation', 'document_chunk']),
            freshness: z.string().datetime(),
            sourceStatus: z
              .enum(['complete', 'incomplete', 'unavailable', 'stale'])
              .optional(),
          })
          .strict(),
      )
      .min(1),
    chart: mrrPlanChartSchema.optional(),
    waterfall: mrrWaterfallSchema.optional(),
    trend: mrrTrendSchema.optional(),
    recommendedNextStep: z
      .object({
        owner: z.literal('Revenue operations'),
        text: z.string().min(1),
        customerIds: z.array(z.string().min(1)).max(5),
      })
      .strict(),
  })
  .strict()
  .superRefine((answer, ctx) => {
    const evidence = new Map(
      answer.evidence.map((item) => [item.evidenceId, item]),
    );
    if (evidence.size !== answer.evidence.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Duplicate evidence IDs.',
      });
    }
    if (
      answer.chart &&
      (evidence.get(answer.chart.sourceEvidenceId)?.type !== 'metric_query' ||
        answer.chart.month !== answer.scope.month ||
        answer.chart.permittedCustomerIds.length !==
          answer.scope.permittedCustomerIds.length ||
        new Set(answer.chart.permittedCustomerIds).size !==
          answer.chart.permittedCustomerIds.length ||
        !answer.chart.permittedCustomerIds.every((id) =>
          answer.scope.permittedCustomerIds.includes(id),
        ))
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Chart requires matching scope and inspectable metric evidence.',
      });
    if (
      answer.trend &&
      (evidence.get(answer.trend.sourceEvidenceId)?.type !== 'metric_query' ||
        answer.trend.data.at(-1)?.month !== answer.scope.month)
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Trend requires metric evidence and must end in the month.',
      });
    if (
      answer.waterfall &&
      evidence.get(answer.waterfall.sourceEvidenceId)?.type !== 'calculation'
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Waterfall requires inspectable movement calculation evidence.',
      });
    if (
      answer.drivers.some(
        (driver) =>
          (driver.movement === 'churn') !==
          (driver.previousMrrEurCents + driver.mrrChangeEurCents === 0),
      )
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'A driver’s movement must match its values.',
      });
    for (const claim of [
      answer.answer,
      answer.summary,
      ...answer.drivers,
      ...answer.context,
    ]) {
      const citations = claim.evidenceIds.map((id) => evidence.get(id));
      if (
        citations.some((citation) => citation === undefined) ||
        !citations.some(
          (citation) =>
            citation?.type ===
            (claim.classification === 'context'
              ? 'document_chunk'
              : claim.classification === 'calculated_delta'
                ? 'calculation'
                : 'metric_query'),
        )
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Claim requires matching inspectable evidence.',
        });
      }
    }
  });

/** One owner's saved investigations, newest first. */
export const investigationListSchema = z
  .object({
    status: z.literal('ok'),
    investigations: z.array(
      z
        .object({
          investigationId: opaqueIdentifier,
          month: calendarMonth,
          permittedCustomerIds: z.array(z.string().min(1)),
          createdAt: z.string().datetime(),
        })
        .strict(),
    ),
  })
  .strict();
export type SavedInvestigations = z.infer<
  typeof investigationListSchema
>['investigations'];

/** What a signed-in user may choose from when starting an investigation. */
export const investigationOptionsSchema = z
  .object({
    status: z.literal('ok'),
    customers: z.array(
      z
        .object({
          customerId: z.string().min(1),
          customerName: z.string().min(1),
        })
        .strict(),
    ),
    /** Oldest first. A month needs complete data, and so does the one before. */
    months: z.array(
      z.object({ month: calendarMonth, available: z.boolean() }).strict(),
    ),
  })
  .strict();
export type InvestigationOptions = z.infer<typeof investigationOptionsSchema>;

export type InvestigationAnswer = z.infer<typeof investigationAnswerSchema>;

export const resolveQuestionRequestSchema = z
  .object({
    question: z.string().trim().min(1).max(1000),
  })
  .strict();

/** A follow-up a question asks for, without the ID each one receives later. */
const questionFollowUpSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('mrr_country_follow_up') }).strict(),
  z.object({ kind: z.literal('customer_churn_follow_up') }).strict(),
  z
    .object({
      kind: z.literal('mrr_cross_source'),
      question: crossSourceQuestionSchema,
    })
    .strict(),
]);
export type QuestionFollowUp = z.infer<typeof questionFollowUpSchema>;

/** Present when a model would have been asked, but none of today's calls were left. */
const modelBudgetSpent = z.literal(true).optional();

const resolvedQuestionSchema = z
  .object({
    status: z.literal('resolved'),
    question: z.string().min(1).max(1000),
    metric: z.literal('mrr'),
    month: calendarMonth,
    comparison: z.literal('previous_period'),
    responseMode: z.literal('investigation'),
    /** The customers named. Empty means every customer the user may see. */
    customerIds: z.array(z.string().min(1)).max(50),
    /** Asked after the investigation completes. */
    followUp: questionFollowUpSchema.optional(),
    /** `model` when it chose the topic. The rules read everything else. */
    readBy: z.enum(['rules', 'model']),
    /** Words the rules do not know, which the model's topic is meant to cover. */
    unknownWords: z.string().min(1).max(1000).optional(),
    modelBudgetSpent,
  })
  .strict();
export type ResolvedQuestion = z.infer<typeof resolvedQuestionSchema>;

export const resolveQuestionResponseSchema = z.discriminatedUnion('status', [
  resolvedQuestionSchema,
  z
    .object({
      status: z.enum(['clarification_required', 'unsupported']),
      message: z.string().min(1),
      /** Questions that can be asked instead. Each one resolves. */
      choices: z.array(z.string().min(1).max(1000)).max(5),
      modelBudgetSpent,
    })
    .strict(),
]);
export type QuestionResolution = z.infer<typeof resolveQuestionResponseSchema>;

/** All a model may say about a question that the rules cannot read. */
export const modelReadingSchema = z
  .object({
    topic: z.enum([
      'change',
      'churn',
      'countries',
      'reasons',
      'support',
      'pricing',
      'none',
    ]),
    /** Whether that topic answers every part of the question. */
    coversEverything: z.boolean(),
  })
  .strict();
export type ModelReading = z.infer<typeof modelReadingSchema>;

export const countryFollowUpRequestSchema = z
  .object({
    kind: z.literal('mrr_country_follow_up'),
    investigationId: opaqueIdentifier,
    /** Optional wording, which must ask for nothing beyond this follow-up. */
    question: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

export const churnFollowUpRequestSchema = z
  .object({
    kind: z.literal('customer_churn_follow_up'),
    investigationId: opaqueIdentifier,
  })
  .strict();
export const customerChurnRateSchema = z
  .object({
    currentMonth: calendarMonth,
    previousMonth: calendarMonth,
    churnedCustomers: z.number().int().nonnegative().safe(),
    startingCustomers: z.number().int().nonnegative().safe(),
    rate: z.number().min(0).max(1).nullable(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      previousMonthOf(value.currentMonth) !== value.previousMonth ||
      value.churnedCustomers > value.startingCustomers ||
      value.rate !==
        (value.startingCustomers === 0
          ? null
          : value.churnedCustomers / value.startingCustomers)
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Customer churn rate must reconcile.',
      });
  });
export const churnFollowUpPlanSchema = z
  .object({
    investigationId: opaqueIdentifier,
    steps: z.tuple([z.literal('get_customer_churn_rate')]),
    maximumToolCalls: z.literal(1),
  })
  .strict();
export const churnFollowUpRecordSchema = z
  .object({
    investigationId: opaqueIdentifier,
    parentInvestigationId: opaqueIdentifier,
    kind: z.literal('customer_churn_follow_up'),
    month: calendarMonth,
    permittedCustomerIds: z.array(z.string().min(1)),
    plan: churnFollowUpPlanSchema,
    status: z.enum(['completed', 'blocked']),
    evidenceIds: z.array(z.string().min(1)),
    evidenceRoles: comparisonEvidenceRolesSchema.optional(),
    warnings: z.array(z.string().min(1)),
  })
  .strict();
export const churnFollowUpAnswerSchema = z
  .object({
    investigationId: opaqueIdentifier,
    parentInvestigationId: opaqueIdentifier,
    permittedCustomerIds: z.array(z.string().min(1)),
    value: customerChurnRateSchema,
    sourceEvidenceIds: z.tuple([
      z.string().min(1),
      z.string().min(1),
      z.string().min(1),
    ]),
    evidence: z.array(investigationEvidenceSchema).length(3),
    warnings: z.array(z.string().min(1)),
  })
  .strict();
export type ChurnFollowUpRecord = z.infer<typeof churnFollowUpRecordSchema>;
export type ChurnFollowUpPlan = z.infer<typeof churnFollowUpPlanSchema>;
export type ChurnFollowUpAnswer = z.infer<typeof churnFollowUpAnswerSchema>;

export const countryMrrComparisonSchema = z
  .object({
    currentMonth: calendarMonth,
    previousMonth: calendarMonth,
    previousMrrEurCents: z.number().int().nonnegative().safe(),
    currentMrrEurCents: z.number().int().nonnegative().safe(),
    mrrChangeEurCents: z.number().int().safe(),
    missingDimensions: z.boolean(),
    rows: z.array(
      z
        .object({
          country: z
            .string()
            .min(1)
            .refine((value) => value.trim().length > 0)
            .nullable(),
          previousMrrEurCents: z.number().int().nonnegative().safe(),
          currentMrrEurCents: z.number().int().nonnegative().safe(),
          mrrChangeEurCents: z.number().int().safe(),
        })
        .strict(),
    ),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      previousMonthOf(value.currentMonth) !== value.previousMonth ||
      new Set(value.rows.map((row) => row.country)).size !==
        value.rows.length ||
      value.missingDimensions !==
        value.rows.some((row) => row.country === null) ||
      value.rows.some(
        (row, index) =>
          index > 0 &&
          (value.rows[index - 1]!.mrrChangeEurCents > row.mrrChangeEurCents ||
            (value.rows[index - 1]!.mrrChangeEurCents ===
              row.mrrChangeEurCents &&
              (value.rows[index - 1]!.country ?? '').localeCompare(
                row.country ?? '',
              ) > 0)),
      ) ||
      value.rows.some(
        (row) =>
          row.currentMrrEurCents - row.previousMrrEurCents !==
          row.mrrChangeEurCents,
      ) ||
      value.currentMrrEurCents - value.previousMrrEurCents !==
        value.mrrChangeEurCents ||
      (
        [
          'previousMrrEurCents',
          'currentMrrEurCents',
          'mrrChangeEurCents',
        ] as const
      ).some(
        (key) =>
          value.rows.reduce((total, row) => total + row[key], 0) !== value[key],
      )
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Country comparison must reconcile with consecutive months and unique rows.',
      });
    }
  });

export const countryFollowUpPlanSchema = z
  .object({
    investigationId: opaqueIdentifier,
    steps: z.tuple([
      z.literal('breakdown_mrr_by_country_previous'),
      z.literal('breakdown_mrr_by_country_current'),
    ]),
    maximumToolCalls: z.literal(2),
  })
  .strict();
export const countryFollowUpRecordSchema = z
  .object({
    investigationId: opaqueIdentifier,
    parentInvestigationId: opaqueIdentifier,
    kind: z.literal('mrr_country_follow_up'),
    month: calendarMonth,
    permittedCustomerIds: z.array(z.string().min(1)),
    plan: countryFollowUpPlanSchema,
    status: z.enum(['completed', 'blocked']),
    evidenceIds: z.array(z.string().min(1)),
    evidenceRoles: comparisonEvidenceRolesSchema.optional(),
    warnings: z.array(z.string().min(1)),
  })
  .strict();

export const countryFollowUpAnswerSchema = z
  .object({
    investigationId: opaqueIdentifier,
    parentInvestigationId: opaqueIdentifier,
    permittedCustomerIds: z.array(z.string().min(1)),
    comparison: countryMrrComparisonSchema,
    evidence: z.array(investigationEvidenceSchema).min(3),
    /** The parent's MRR totals, under the parent's own evidence IDs. */
    parentEvidence: z.array(investigationEvidenceSchema).length(2),
    sourceEvidenceIds: z.array(z.string().min(1)).length(3),
    limitations: z.array(z.string().min(1)),
  })
  .strict()
  .refine(
    (value) =>
      value.sourceEvidenceIds.every((id, index) =>
        value.evidence.some(
          (item) =>
            item.evidenceId === id &&
            item.type === (index === 2 ? 'calculation' : 'metric_query') &&
            item.integrity !== 'invalid',
        ),
      ) && new Set(value.sourceEvidenceIds).size === 3,
    'Country values require inspectable query and calculation evidence.',
  );
export type CountryFollowUpRecord = z.infer<typeof countryFollowUpRecordSchema>;
export type CountryFollowUpAnswer = z.infer<typeof countryFollowUpAnswerSchema>;
export type CountryFollowUpPlan = z.infer<typeof countryFollowUpPlanSchema>;

export const customerFollowUpRequestSchema = z
  .object({
    kind: z.literal('mrr_customer_follow_up'),
    investigationId: opaqueIdentifier,
    country: z
      .string()
      .min(1)
      .refine((value) => value.trim().length > 0)
      .nullable(),
  })
  .strict();
const contributionRowSchema = z
  .object({
    customerId: z.string().min(1),
    /** Missing from evidence saved before names were kept. */
    customerName: z.string().min(1).optional(),
    previousMrrEurCents: z.number().int().nonnegative().safe(),
    currentMrrEurCents: z.number().int().nonnegative().safe(),
    mrrChangeEurCents: z.number().int().safe(),
  })
  .strict();
export const customerCountryContributionsSchema = z
  .object({
    country: customerFollowUpRequestSchema.shape.country,
    currentMonth: calendarMonth,
    previousMonth: calendarMonth,
    previousMrrEurCents: z.number().int().nonnegative().safe(),
    currentMrrEurCents: z.number().int().nonnegative().safe(),
    mrrChangeEurCents: z.number().int().safe(),
    rows: z.array(contributionRowSchema),
    largestLosses: z.array(contributionRowSchema).max(5),
    positiveOffsetsEurCents: z.number().int().nonnegative().safe(),
    remainingNetMovementEurCents: z.number().int().safe(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const losses = value.rows
      .filter((row) => row.mrrChangeEurCents < 0)
      .slice(0, 5);
    if (
      previousMonthOf(value.currentMonth) !== value.previousMonth ||
      new Set(value.rows.map((row) => row.customerId)).size !==
        value.rows.length ||
      value.rows.some(
        (row, index) =>
          row.currentMrrEurCents - row.previousMrrEurCents !==
            row.mrrChangeEurCents ||
          (index > 0 &&
            (value.rows[index - 1]!.mrrChangeEurCents > row.mrrChangeEurCents ||
              (value.rows[index - 1]!.mrrChangeEurCents ===
                row.mrrChangeEurCents &&
                value.rows[index - 1]!.customerId.localeCompare(
                  row.customerId,
                ) > 0))),
      ) ||
      JSON.stringify(losses) !== JSON.stringify(value.largestLosses) ||
      value.currentMrrEurCents - value.previousMrrEurCents !==
        value.mrrChangeEurCents ||
      (
        [
          'previousMrrEurCents',
          'currentMrrEurCents',
          'mrrChangeEurCents',
        ] as const
      ).some(
        (key) =>
          value.rows.reduce((sum, row) => sum + row[key], 0) !== value[key],
      ) ||
      value.positiveOffsetsEurCents !==
        value.rows
          .filter((row) => row.mrrChangeEurCents > 0)
          .reduce((sum, row) => sum + row.mrrChangeEurCents, 0) ||
      value.remainingNetMovementEurCents !==
        value.mrrChangeEurCents -
          value.positiveOffsetsEurCents -
          losses.reduce((sum, row) => sum + row.mrrChangeEurCents, 0)
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Customer contributions must rank and reconcile exactly.',
      });
  });
export const customerCountryQueryEvidenceSchema = investigationEvidenceSchema
  .extend({
    type: z.literal('metric_query'),
    source: z.literal('analytics.subscription_month'),
    integrity: z.literal('valid'),
    scope: z
      .object({
        month: calendarMonth,
        country: customerFollowUpRequestSchema.shape.country,
        filters: z.object({ customerIds: customerIds.optional() }).strict(),
        metric: z.literal('customer_country_mrr'),
        definitionVersion: z.string().min(1),
        sourceStatus: z.literal('complete'),
      })
      .strict(),
    content: z
      .object({
        month: calendarMonth,
        country: customerFollowUpRequestSchema.shape.country,
        mrrEurCents: z.number().int().nonnegative().safe(),
        rows: z.array(
          z
            .object({
              customerId: z.string().min(1),
              customerName: z.string().min(1).optional(),
              mrrEurCents: z.number().int().nonnegative().safe(),
            })
            .strict(),
        ),
      })
      .strict(),
  })
  .strict();
export const customerFollowUpPlanSchema = z
  .object({
    investigationId: opaqueIdentifier,
    steps: z.tuple([z.literal('get_customer_country_contributions')]),
    maximumToolCalls: z.literal(1),
  })
  .strict();
export const customerFollowUpRecordSchema = countryFollowUpRecordSchema
  .extend({
    kind: z.literal('mrr_customer_follow_up'),
    country: customerFollowUpRequestSchema.shape.country,
    plan: customerFollowUpPlanSchema,
  })
  .strict();
export const customerFollowUpAnswerSchema = z
  .object({
    investigationId: opaqueIdentifier,
    parentInvestigationId: opaqueIdentifier,
    permittedCustomerIds: z.array(z.string().min(1)),
    contributions: customerCountryContributionsSchema,
    evidence: z.array(investigationEvidenceSchema).min(3),
    /** The country comparison's evidence, under its own evidence IDs. */
    parentEvidence: z.array(investigationEvidenceSchema).min(3),
    sourceEvidenceIds: z.array(z.string().min(1)).length(3),
    limitations: z.array(z.string().min(1)),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.sourceEvidenceIds).size === 3 &&
      value.sourceEvidenceIds.every((id, index) =>
        value.evidence.some(
          (item) =>
            item.evidenceId === id &&
            item.integrity === 'valid' &&
            item.type === (index === 2 ? 'calculation' : 'metric_query'),
        ),
      ),
    'Contributions require query and calculation citations.',
  );
export type CustomerFollowUpRecord = z.infer<
  typeof customerFollowUpRecordSchema
>;
export type CustomerFollowUpPlan = z.infer<typeof customerFollowUpPlanSchema>;
export type CustomerFollowUpAnswer = z.infer<
  typeof customerFollowUpAnswerSchema
>;

export const operationalSourceSchema = z.enum(['crm', 'support', 'usage']);
export const operationalRecordSchema = z
  .object({
    recordId: opaqueIdentifier,
    customerId: z.string().min(1),
    source: operationalSourceSchema,
    month: calendarMonth,
    observedAt: z.string().datetime(),
    freshness: z.string().datetime(),
    activeUsers: z.number().int().nonnegative().safe().nullable(),
    category: z.string().min(1).max(100),
    note: z.string().min(1).max(1000),
  })
  .strict();
export const operationalSnapshotSchema = z
  .object({
    label: z.literal('synthetic'),
    coverage: z.array(
      z
        .object({
          source: operationalSourceSchema,
          month: calendarMonth,
          status: z.enum(['complete', 'incomplete', 'unavailable', 'stale']),
          freshness: z.string().datetime(),
        })
        .strict(),
    ),
    rows: z.array(operationalRecordSchema).max(5000),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.coverage.map((item) => `${item.source}:${item.month}`))
        .size === value.coverage.length,
    'Coverage periods must be unique.',
  )
  .refine(
    (value) =>
      new Set(value.rows.map((row) => row.recordId)).size === value.rows.length,
    'Record IDs must be unique.',
  )
  .refine((value) => {
    const usage = value.rows.filter((row) => row.source === 'usage');
    return (
      new Set(usage.map((row) => `${row.customerId}:${row.month}`)).size ===
      usage.length
    );
  }, 'Monthly usage observations must be unique per customer.');
export const operationalRequestSchema = z
  .object({
    month: calendarMonth,
    customerIds,
    source: operationalSourceSchema,
  })
  .strict();
export type OperationalRecord = z.infer<typeof operationalRecordSchema>;
export type OperationalSource = z.infer<typeof operationalSourceSchema>;

export const crossSourceRequestSchema = z
  .object({
    kind: z.literal('mrr_cross_source'),
    investigationId: opaqueIdentifier,
    question: crossSourceQuestionSchema,
  })
  .strict();
export const modelPlanSchema = z
  .object({ tools: z.array(operationalSourceSchema).min(1).max(3) })
  .strict()
  .refine(
    (plan) => new Set(plan.tools).size === plan.tools.length,
    'Tools must be unique.',
  );
const hypothesisSchema = z
  .object({
    kind: z.enum(['pricing', 'support', 'usage']),
    supportingEvidenceIds: z.array(opaqueIdentifier).min(1).max(10),
    contradictoryEvidenceIds: z.array(opaqueIdentifier).max(10),
  })
  .strict();
export const modelSynthesisSchema = z
  .object({ hypotheses: z.array(hypothesisSchema).max(3) })
  .strict();

/** `malformed` replies are never stored, because they can say anything. */
const replyRejection = z.enum(['no_reply', 'malformed']);
/** What the model proposed, and why the application refused any of it. */
export const modelReviewSchema = z
  .object({
    plan: z
      .object({
        proposed: modelPlanSchema.innerType().shape.tools.optional(),
        rejection: z
          .enum([...replyRejection.options, 'not_approved'])
          .optional(),
      })
      .strict(),
    /** Absent when the plan failed, because the model was not asked again. */
    synthesis: z
      .object({
        rejection: replyRejection.optional(),
        hypotheses: z
          .array(
            hypothesisSchema.extend({
              rejection: z
                .enum([
                  'evidence_unavailable',
                  'evidence_unreliable',
                  'facts_do_not_match',
                  'after_cancellation',
                ])
                .optional(),
            }),
          )
          .max(3),
      })
      .strict()
      .optional(),
  })
  .strict();
export type ModelReview = z.infer<typeof modelReviewSchema>;
export const crossSourcePlanSchema = z
  .object({
    investigationId: opaqueIdentifier,
    steps: z.array(operationalSourceSchema).max(3),
    maximumToolCalls: z.literal(4),
    deadlineMs: z.literal(30000),
    /** `unavailable`: the model's choice failed, so the fixed one was used. */
    planner: z.enum(['deterministic', 'model', 'unavailable']),
  })
  .strict();
export const crossSourceRecordSchema = z
  .object({
    investigationId: opaqueIdentifier,
    parentInvestigationId: opaqueIdentifier,
    kind: z.literal('mrr_cross_source'),
    month: calendarMonth,
    permittedCustomerIds: z.array(z.string().min(1)),
    customerIds: z.array(z.string().min(1)).max(50),
    plan: crossSourcePlanSchema,
    status: z.enum(['completed', 'blocked']),
    evidenceIds: z.array(z.string().min(1)),
    warnings: z.array(z.string().min(1)),
    question: crossSourceRequestSchema.shape.question,
    hypotheses: modelSynthesisSchema.shape.hypotheses,
    modelStatus: z.enum(['disabled', 'completed', 'unavailable']),
    /** Absent without a model, and from records saved before it was kept. */
    modelReview: modelReviewSchema.optional(),
    elapsedMs: z.number().nonnegative(),
  })
  .strict();
export type CrossSourceRecord = z.infer<typeof crossSourceRecordSchema>;
export type CrossSourcePlan = z.infer<typeof crossSourcePlanSchema>;
export const storedInvestigationRecordSchema = z.union([
  mrrDeclineRecordSchema,
  churnFollowUpRecordSchema,
  countryFollowUpRecordSchema,
  customerFollowUpRecordSchema,
  crossSourceRecordSchema,
]);

/** The follow-ups below an investigation, in the order asked, and who may add. */
export const investigationPathSchema = z
  .object({
    status: z.literal('ok'),
    owned: z.boolean(),
    shared: z.boolean(),
    records: z.array(storedInvestigationRecordSchema),
  })
  .strict();

/** Every investigation that ran, whether it was started or followed up. */
export const investigationResponseSchema = z
  .object({
    status: z.enum(['completed', 'blocked']),
    record: storedInvestigationRecordSchema,
    warnings: z.array(z.string().min(1)),
    error: z.string().min(1).optional(),
  })
  .strict();
export type InvestigationResponse = z.infer<typeof investigationResponseSchema>;

/** Every request that was refused before anything ran. */
export const investigationFailureSchema = z
  .object({
    status: z.enum([
      'invalid_request',
      'unsupported',
      'invalid_parent',
      'conflict',
    ]),
    error: z.string().min(1).optional(),
  })
  .strict();

export const crossSourceAnswerSchema = z
  .object({
    record: crossSourceRecordSchema,
    evidence: investigationEvidenceSchema.array(),
    operationalEvidenceIds: z.array(z.string()),
    parentEvidence: investigationEvidenceSchema.array(),
  })
  .strict();
export type CrossSourceAnswer = z.infer<typeof crossSourceAnswerSchema>;
