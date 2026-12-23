import type {
  InvestigationResponse,
  QuestionFollowUp,
} from '@executive-bi/schemas';
import { countryName } from './format.ts';

type StepKind = 'churn' | 'country' | 'customers' | 'context';

/** A follow-up on the path, and the finding it was asked from. */
export type PathStep = {
  id: number;
  kind: StepKind;
  from: StepKind | 'answer';
  question: string;
  /** Its name in the overview of the path. */
  label: string;
};
type NewStep = Omit<PathStep, 'id'>;

export const churnStep = {
  kind: 'churn',
  from: 'answer',
  question: 'What share of customers left?',
  label: 'Share lost',
} as const;

export const countryStep = {
  kind: 'country',
  from: 'answer',
  question: 'Which countries did the change come from?',
  label: 'Countries',
} as const;

export function customersStep(country: string | null): NewStep {
  const name = countryName(country);
  return {
    kind: 'customers',
    from: 'country',
    question: `Who is behind the change in ${name}?`,
    label: `Customers in ${name}`,
  };
}

/** Each question about reasons, and the exact one the API supports for it. */
export const REASONS = [
  [
    'Why did these customers leave or pay less?',
    'Investigate revenue losses across sources',
  ],
  [
    'Did they contact support or use the product less?',
    'Did those accounts have support escalations or declining usage?',
  ],
  [
    'Did pricing play a part?',
    'What evidence supports a pricing-related explanation?',
  ],
] as const;

/** How the page words a follow-up that was asked for in a typed question. */
export function followUpQuestion(followUp: QuestionFollowUp) {
  switch (followUp.kind) {
    case 'customer_churn_follow_up':
      return churnStep.question;
    case 'mrr_country_follow_up':
      return countryStep.question;
    case 'mrr_cross_source':
      return contextStep('answer', undefined, followUp.question).question;
  }
}

/** `country` is the one whose customers were asked about, if any. */
export function contextStep(
  from: 'answer' | 'customers',
  country: string | null | undefined,
  sources: string,
): NewStep {
  const where =
    from === 'customers' && country !== undefined
      ? ` in ${countryName(country)}`
      : '';
  const [question] = REASONS.find((reason) => reason[1] === sources)!;
  return {
    kind: 'context',
    from,
    // The same question can be open for all losses and for one country.
    question: question.replace('these customers', `these customers${where}`),
    label: `Reasons${where}`,
  };
}

/** Adds a step in place of one of its kind and all that came from that one. */
export function withStep<Step extends PathStep>(
  path: readonly Step[],
  step: Omit<Step, 'id'>,
): Step[] {
  const removed = new Set<PathStep['from']>([step.kind]);
  // Steps are in the order asked, so a step always follows its origin.
  const kept = path.filter(({ kind, from }) => {
    if (removed.has(from)) removed.add(kind);
    return !removed.has(kind);
  });
  const id = Math.max(0, ...path.map((item) => item.id)) + 1;
  return [...kept, { ...step, id } as Step];
}

type StoredRecord = InvestigationResponse['record'];

/** Repeats saved follow-ups in order, to arrive at the path as it was left. */
export function savedPath(
  rootId: string,
  records: readonly StoredRecord[],
): (PathStep & { recordId: string })[] {
  const byId = new Map(records.map((item) => [item.investigationId, item]));
  let path: (PathStep & { recordId: string })[] = [];
  for (const record of records) {
    const recordId = record.investigationId;
    if (record.kind === 'customer_churn_follow_up')
      path = withStep(path, { ...churnStep, recordId });
    else if (record.kind === 'mrr_country_follow_up')
      path = withStep(path, { ...countryStep, recordId });
    else if (record.kind === 'mrr_customer_follow_up')
      path = withStep(path, { ...customersStep(record.country), recordId });
    else if (
      record.kind === 'mrr_cross_source' &&
      REASONS.some((reason) => reason[1] === record.question)
    ) {
      const parent = byId.get(record.parentInvestigationId);
      const country =
        parent?.kind === 'mrr_customer_follow_up' ? parent.country : undefined;
      const from =
        record.parentInvestigationId === rootId ? 'answer' : 'customers';
      path = withStep(path, {
        ...contextStep(from, country, record.question),
        recordId,
      });
    }
  }
  return path;
}
