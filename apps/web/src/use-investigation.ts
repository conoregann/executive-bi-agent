import { useRef, useState } from 'react';
import type {
  ChurnFollowUpAnswer,
  CountryFollowUpAnswer,
  CrossSourceAnswer,
  CustomerFollowUpAnswer,
  InvestigationAnswer,
  InvestigationEvidence,
  InvestigationResponse,
} from '@executive-bi/schemas';
import {
  investigateCrossSource,
  readAnswer,
  readChurnFollowUpAnswer,
  readCountryFollowUpAnswer,
  readCustomerFollowUpAnswer,
  readEvidence,
  startChurnFollowUp,
  startCountryFollowUp,
  startCustomerFollowUp,
  startInvestigation,
} from './client.ts';
import { countryName } from './format.ts';
import { useRequest, type RequestState } from './use-request.ts';

export type MrrRecord = Extract<
  InvestigationResponse['record'],
  { kind: 'mrr_decline' }
>;
export type MainAnswer = { record: MrrRecord; answer: InvestigationAnswer };

/** The figure or citation whose trail is open. */
export type TrailTarget = {
  /** The investigation that stored the evidence. */
  investigationId: string;
  evidenceId: string;
  title: string;
  /** The sentence the figure belongs to. */
  claim?: string;
  /** The figure as written, highlighted at every step. */
  value?: string;
  /** The row a figure belongs to; without it, the figure is a total. */
  focus?: {
    field: 'customerId' | 'country' | 'dimensionValue' | 'month';
    value: string | null;
  };
};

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

export type HistoryEntry = {
  path: readonly PathStep[];
  main: RequestState<MainAnswer> & { answer: MainAnswer };
  churn: RequestState<ChurnFollowUpAnswer>;
  country: RequestState<CountryFollowUpAnswer>;
  customers: RequestState<CustomerFollowUpAnswer>;
  context: RequestState<CrossSourceAnswer>;
};

/** Wide enough for the trail to sit beside the answer. */
export const WIDE = '(min-width: 1041px)';

export type Investigation = ReturnType<typeof useInvestigation>;

/** One investigation with its follow-ups, open evidence, and session history. */
export function useInvestigation() {
  const main = useRequest<MainAnswer>();
  const churn = useRequest<ChurnFollowUpAnswer>();
  const country = useRequest<CountryFollowUpAnswer>();
  const customers = useRequest<CustomerFollowUpAnswer>();
  const context = useRequest<CrossSourceAnswer>();
  const evidence = useRequest<readonly InvestigationEvidence[]>();
  const [path, setPath] = useState<readonly PathStep[]>([]);
  const stepId = useRef(0);
  const [trail, setTrail] = useState<TrailTarget>();
  const [earlier, setEarlier] = useState<HistoryEntry[]>([]);
  const busy = [main, churn, country, customers, context].some(
    (request) => request.state.busy,
  );

  // The open investigation leads the history; the rest were open before it.
  const { answer } = main.state;
  const open: HistoryEntry | undefined = answer && {
    path,
    main: { ...main.state, answer },
    churn: churn.state,
    country: country.state,
    customers: customers.state,
    context: context.state,
  };
  const history = [
    ...(open ? [open] : []),
    ...earlier.filter((entry) => entry.main.id !== open?.main.id),
  ].slice(0, 20);

  const followUps = { churn, country, customers, context };

  /** Adds a step. An earlier one of its kind goes, with all that came from it. */
  function addStep(step: Omit<PathStep, 'id'>) {
    const removed = new Set<PathStep['from']>([step.kind]);
    // Steps are in the order asked, so a step always follows its origin.
    const kept = path.filter(({ kind, from }) => {
      if (removed.has(from)) removed.add(kind);
      return !removed.has(kind);
    });
    for (const { kind } of path) if (removed.has(kind)) followUps[kind].set();
    stepId.current += 1;
    setPath([...kept, { ...step, id: stepId.current }]);
  }

  function start(month: string, customerIds: readonly string[]) {
    setEarlier(history);
    setPath([]);
    for (const request of Object.values(followUps)) request.set();
    closeTrail();
    return main.run('Investigating the change in MRR…', async () => {
      const result = await startInvestigation(month, customerIds);
      const { record } = result;
      const id = record.investigationId;
      if (result.status === 'blocked')
        return {
          id,
          message: `Investigation blocked: ${result.error ?? 'Required evidence is unavailable.'} ${result.warnings.join(' ')}`,
        };
      const answer = await readAnswer(id);
      showHeadlineTrail(record, answer);
      return { id, answer: { record, answer }, message: '' };
    });
  }

  async function calculateChurn(question: string) {
    const parent = main.state.id;
    if (!parent) return;
    addStep({ kind: 'churn', from: 'answer', question, label: 'Share lost' });
    await churn.run(
      'Calculating customer churn from both monthly snapshots…',
      async () => {
        const { status, record, warnings } = await startChurnFollowUp(parent);
        const id = record.investigationId;
        if (status === 'blocked')
          return {
            id,
            message: `Customer churn unavailable. Retained record: ${id}. ${warnings.join(' ')}`,
          };
        return {
          id,
          answer: await readChurnFollowUpAnswer(id),
          message: 'Customer churn follow-up complete.',
        };
      },
    );
  }

  async function compareCountries(question: string) {
    const parent = main.state.id;
    if (!parent) return;
    addStep({ kind: 'country', from: 'answer', question, label: 'Countries' });
    await country.run(
      'Comparing country MRR against the previous month…',
      async () => {
        const { status, record, warnings } = await startCountryFollowUp(parent);
        const id = record.investigationId;
        if (status === 'blocked')
          return {
            id,
            message: `Country follow-up blocked: required analytics are unavailable or do not reconcile. Retained record: ${id}. ${warnings.join(' ')}`,
          };
        return {
          id,
          answer: await readCountryFollowUpAnswer(id),
          message: 'Country follow-up complete.',
        };
      },
    );
  }

  async function showCustomers(countryCode: string | null) {
    const parent = country.state.id;
    if (!parent) return;
    const name = countryName(countryCode);
    addStep({
      kind: 'customers',
      from: 'country',
      question: `Who is behind the change in ${name}?`,
      label: `Customers in ${name}`,
    });
    await customers.run(
      `Loading customer contributions for ${name}…`,
      async () => {
        const { status, record, warnings } = await startCustomerFollowUp(
          parent,
          countryCode,
        );
        const id = record.investigationId;
        if (status === 'blocked')
          return {
            id,
            message: `Customer drill-down blocked: required evidence is unavailable or no longer matches the country comparison. Retained record: ${id}. ${warnings.join(' ')}`,
          };
        return {
          id,
          answer: await readCustomerFollowUpAnswer(id),
          message: 'Customer drill-down complete.',
        };
      },
    );
  }

  /**
   * Looks for reasons in other sources, for the customers of one finding.
   * `sources` is the exact question the API supports.
   */
  async function findContext(
    from: 'answer' | 'customers',
    question: string,
    sources: string,
  ) {
    const parent = (from === 'customers' ? customers : main).state.id;
    if (!parent) return;
    const { country: code } = customers.state.answer?.contributions ?? {};
    addStep({
      kind: 'context',
      from,
      question,
      label:
        from === 'customers' && code !== undefined
          ? `Reasons in ${countryName(code)}`
          : 'Reasons',
    });
    await context.run(
      'Validating retained revenue evidence, planning approved sources, then gathering scoped context…',
      async () => {
        const { answer, investigationId } = await investigateCrossSource(
          parent,
          sources,
        );
        return {
          id: investigationId,
          answer,
          message: 'Context investigation complete.',
        };
      },
    );
  }

  /** Reads the evidence behind a figure, and what that was calculated from. */
  async function openTrail(target: TrailTarget) {
    setTrail(target);
    await evidence.run('Loading the evidence…', async () => {
      const read = (evidenceId: string) =>
        readEvidence(target.investigationId, evidenceId);
      try {
        const root = await read(target.evidenceId);
        const inputs = root.content.inputEvidenceIds;
        return {
          answer: [
            root,
            ...(Array.isArray(inputs)
              ? await Promise.all((inputs as string[]).map(read))
              : []),
          ],
          message: '',
        };
      } catch {
        throw new Error(
          'The evidence is unavailable. Try selecting the figure again.',
        );
      }
    });
  }

  function closeTrail() {
    setTrail(undefined);
    evidence.set();
  }

  /** Beside the answer, the trail of the headline is open from the start. */
  function showHeadlineTrail(record: MrrRecord, answer: InvestigationAnswer) {
    const target = headlineTarget(record, answer);
    if (target && matchMedia(WIDE).matches) void openTrail(target);
  }

  /** Restores a finished investigation without running anything again. */
  function reopen(entry: HistoryEntry) {
    setEarlier(history);
    closeTrail();
    showHeadlineTrail(entry.main.answer.record, entry.main.answer.answer);
    setPath(entry.path);
    main.set({ ...entry.main, message: '' });
    churn.set({ ...entry.churn, message: '' });
    country.set({ ...entry.country, message: '' });
    customers.set({ ...entry.customers, message: '' });
    context.set({ ...entry.context, message: '' });
  }

  return {
    busy,
    main: main.state,
    churn: churn.state,
    country: country.state,
    customers: customers.state,
    context: context.state,
    path,
    trail,
    evidence: evidence.state,
    history,
    start,
    calculateChurn,
    compareCountries,
    showCustomers,
    findContext,
    openTrail,
    closeTrail,
    reopen,
  };
}

/** The trail of the change stated in the headline, if there was a change. */
export function headlineTarget(
  record: MrrRecord,
  { answer }: InvestigationAnswer,
): (TrailTarget & { value: string }) | undefined {
  const value = /€[\d,.]*\d/u.exec(answer.text)?.[0];
  if (!value || !record.evidenceRoles) return undefined;
  return {
    investigationId: record.investigationId,
    evidenceId: record.evidenceRoles.change,
    title: 'Where this change comes from',
    claim: answer.text,
    value,
  };
}
