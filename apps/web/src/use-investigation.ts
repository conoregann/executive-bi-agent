import { useState } from 'react';
import type {
  ChurnFollowUpAnswer,
  CountryFollowUpAnswer,
  CrossSourceAnswer,
  CustomerFollowUpAnswer,
  InvestigationAnswer,
  InvestigationEvidence,
  InvestigationResponse,
  QuestionFollowUp,
} from '@executive-bi/schemas';
import {
  investigateCrossSource,
  readAnswer,
  readChurnFollowUpAnswer,
  readCountryFollowUpAnswer,
  readCrossSourceAnswer,
  readCustomerFollowUpAnswer,
  readEvidence,
  readSaved,
  setShared,
  startChurnFollowUp,
  startCountryFollowUp,
  startCustomerFollowUp,
  startInvestigation,
} from './client.ts';
import { countryName } from './format.ts';
import { showLink } from './link.ts';
import {
  churnStep,
  contextStep,
  countryStep,
  customersStep,
  savedPath,
  withStep,
  type PathStep,
} from './path-steps.ts';
import { useRequest } from './use-request.ts';

export type MrrRecord = Extract<
  InvestigationResponse['record'],
  { kind: 'mrr_decline' }
>;
export type MainAnswer = {
  record: MrrRecord;
  answer: InvestigationAnswer;
  /** Only the owner can ask follow-ups or share. */
  owned: boolean;
  shared: boolean;
};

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

/** Wide enough for the trail to sit beside the answer. */
export const WIDE = '(min-width: 1041px)';

export type Investigation = ReturnType<typeof useInvestigation>;

type SavedStep = { step: PathStep; restore: () => void };

/** One investigation with its follow-ups and open evidence. */
export function useInvestigation() {
  const main = useRequest<MainAnswer>();
  const churn = useRequest<ChurnFollowUpAnswer>();
  const country = useRequest<CountryFollowUpAnswer>();
  const customers = useRequest<CustomerFollowUpAnswer>();
  const context = useRequest<CrossSourceAnswer>();
  const evidence = useRequest<readonly InvestigationEvidence[]>();
  /** Counts what was opened, so the same investigation can open twice. */
  const [visit, setVisit] = useState(0);
  const [path, setPath] = useState<readonly PathStep[]>([]);
  const [trail, setTrail] = useState<TrailTarget>();
  const busy = [main, churn, country, customers, context].some(
    (request) => request.state.busy,
  );

  const followUps = { churn, country, customers, context };

  /**
   * Adds a step. An earlier one of its kind goes, with all that came from it.
   * `opened` is an investigation opened just now, which has no steps yet.
   */
  function addStep(step: Omit<PathStep, 'id'>, opened?: string) {
    const current = opened ? [] : path;
    const next = withStep(current, step);
    for (const { kind } of current)
      if (kind === step.kind || !next.some((item) => item.kind === kind))
        followUps[kind].set();
    setPath(next);
  }

  /** Clears the page for another investigation. */
  function reset() {
    setVisit((value) => value + 1);
    setPath([]);
    for (const request of [main, ...Object.values(followUps)]) request.set();
    closeTrail();
  }

  async function start(
    month: string,
    customerIds: readonly string[],
    followUp?: QuestionFollowUp,
  ) {
    reset();
    let opened: MainAnswer | undefined;
    const latest = await main.run(
      'Investigating the change in MRR…',
      async () => {
        const result = await startInvestigation(month, customerIds);
        const { record } = result;
        const id = record.investigationId;
        if (result.status === 'blocked')
          return {
            id,
            message: `Investigation blocked: ${result.error ?? 'Required evidence is unavailable.'} ${result.warnings.join(' ')}`,
          };
        const answer = await readAnswer(id);
        opened = { record, answer, owned: true, shared: false };
        return { id, answer: opened, message: '' };
      },
    );
    if (!latest || !opened) return;
    showLink(opened.record.investigationId);
    showHeadlineTrail(opened);
    const id = opened.record.investigationId;
    if (followUp?.kind === 'customer_churn_follow_up') await calculateChurn(id);
    if (followUp?.kind === 'mrr_country_follow_up') await compareCountries(id);
    // Reasons can only be looked for when some customers lost MRR.
    if (followUp?.kind === 'mrr_cross_source' && opened.answer.drivers.length)
      await findContext('answer', followUp.question, id);
  }

  /** Opens a saved investigation as it was left. Reads only; nothing runs. */
  async function open(id: string) {
    reset();
    let opened: MainAnswer | undefined;
    let saved: SavedStep[] = [];
    const latest = await main.run('Opening the investigation…', async () => {
      const { record, records, owned, shared } = await readSaved(id);
      const [answer, steps] = await Promise.all([
        readAnswer(id),
        Promise.all(savedPath(id, records).map(readStep)),
      ]);
      saved = steps;
      opened = { record, answer, owned, shared };
      return { id, answer: opened, message: '' };
    });
    if (!latest || !opened) return;
    setPath(saved.map(({ step }) => step));
    for (const { restore } of saved) restore();
    showHeadlineTrail(opened);
  }

  /** Reads one saved step, to be shown once the whole path has been read. */
  async function readStep(step: PathStep & { recordId: string }) {
    const { recordId: id, ...item } = step;
    const done = { busy: false, message: '', id };
    switch (step.kind) {
      case 'churn': {
        const answer = await readChurnFollowUpAnswer(id);
        return { step: item, restore: () => churn.set({ ...done, answer }) };
      }
      case 'country': {
        const answer = await readCountryFollowUpAnswer(id);
        return { step: item, restore: () => country.set({ ...done, answer }) };
      }
      case 'customers': {
        const answer = await readCustomerFollowUpAnswer(id);
        return {
          step: item,
          restore: () => customers.set({ ...done, answer }),
        };
      }
      case 'context': {
        const answer = await readCrossSourceAnswer(id);
        return { step: item, restore: () => context.set({ ...done, answer }) };
      }
    }
  }

  /** Lets others with the same access read this investigation, or stops that. */
  async function share(shared: boolean) {
    const { id, answer } = main.state;
    if (!id || !answer) return;
    await setShared(id, shared);
    main.set({ ...main.state, answer: { ...answer, shared } });
  }

  async function calculateChurn(opened?: string) {
    const parent = opened ?? main.state.id;
    if (!parent) return;
    addStep(churnStep, opened);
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

  async function compareCountries(opened?: string) {
    const parent = opened ?? main.state.id;
    if (!parent) return;
    addStep(countryStep, opened);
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
    addStep(customersStep(countryCode));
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
    sources: string,
    opened?: string,
  ) {
    const parent = opened ?? (from === 'customers' ? customers : main).state.id;
    if (!parent) return;
    const { country: code } = customers.state.answer?.contributions ?? {};
    addStep(contextStep(from, code, sources), opened);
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
  function showHeadlineTrail({ record, answer }: MainAnswer) {
    const target = headlineTarget(record, answer);
    if (target && matchMedia(WIDE).matches) void openTrail(target);
  }

  return {
    busy,
    visit,
    main: main.state,
    churn: churn.state,
    country: country.state,
    customers: customers.state,
    context: context.state,
    path,
    trail,
    evidence: evidence.state,
    start,
    calculateChurn,
    compareCountries,
    showCustomers,
    findContext,
    openTrail,
    closeTrail,
    open,
    reset,
    share,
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
