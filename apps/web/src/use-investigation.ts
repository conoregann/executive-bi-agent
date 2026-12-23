import { useState } from 'react';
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
import { useRequest, type RequestState } from './use-request.ts';

export type MrrRecord = Extract<
  InvestigationResponse['record'],
  { kind: 'mrr_decline' }
>;
export type MainAnswer = { record: MrrRecord; answer: InvestigationAnswer };

export type HistoryEntry = {
  main: RequestState<MainAnswer> & { answer: MainAnswer };
  churn: RequestState<ChurnFollowUpAnswer>;
  country: RequestState<CountryFollowUpAnswer>;
  customers: RequestState<CustomerFollowUpAnswer>;
  context: RequestState<CrossSourceAnswer>;
};

export type Investigation = ReturnType<typeof useInvestigation>;

/** One investigation with its follow-ups, open evidence, and session history. */
export function useInvestigation() {
  const main = useRequest<MainAnswer>();
  const churn = useRequest<ChurnFollowUpAnswer>();
  const country = useRequest<CountryFollowUpAnswer>();
  const customers = useRequest<CustomerFollowUpAnswer>();
  const context = useRequest<CrossSourceAnswer>();
  const evidence = useRequest<InvestigationEvidence>();
  const [earlier, setEarlier] = useState<HistoryEntry[]>([]);
  const busy = [main, churn, country, customers, context].some(
    (request) => request.state.busy,
  );

  // The open investigation leads the history; the rest were open before it.
  const { answer } = main.state;
  const open: HistoryEntry | undefined = answer && {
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

  function start(month: string, customerIds: string) {
    setEarlier(history);
    churn.set();
    country.set();
    customers.set();
    context.set();
    evidence.set();
    return main.run('Running the five-step MRR investigation…', async () => {
      const result = await startInvestigation(month, customerIds);
      const { record } = result;
      const id = record.investigationId;
      if (result.status === 'blocked')
        return {
          id,
          message: `Investigation blocked: ${result.error ?? 'Required evidence is unavailable.'} ${result.warnings.join(' ')}`,
        };
      return {
        id,
        answer: { record, answer: await readAnswer(id) },
        message: '',
      };
    });
  }

  async function calculateChurn() {
    const parent = main.state.id;
    if (!parent) return;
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

  async function compareCountries() {
    const parent = main.state.id;
    if (!parent) return;
    customers.set();
    context.set();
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
    context.set();
    await customers.run(
      `Loading customer contributions for ${countryCode ?? 'unassigned country'}…`,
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

  /** Uses the selected customers when there are any, otherwise the whole answer. */
  async function findContext(question: string) {
    const parent = customers.state.id ?? main.state.id;
    if (!parent) return;
    await context.run(
      'Validating retained revenue evidence, planning approved sources, then gathering scoped context…',
      async () => {
        const { answer, investigationId } = await investigateCrossSource(
          parent,
          question,
        );
        return {
          id: investigationId,
          answer,
          message: 'Context investigation complete.',
        };
      },
    );
  }

  /** Reads one evidence item of the investigation that stored it. */
  async function inspect(evidenceId: string, investigationId?: string) {
    if (!investigationId) return;
    await evidence.run('Loading protected evidence…', async () => {
      try {
        return {
          answer: await readEvidence(investigationId, evidenceId),
          message: '',
        };
      } catch {
        throw new Error(
          'Evidence unavailable. Try opening the citation again.',
        );
      }
    });
  }

  /** Shows evidence an answer already returned, so nothing is requested. */
  function showEvidence(item: InvestigationEvidence) {
    evidence.set({ busy: false, message: '', answer: item });
  }

  /** Restores a finished investigation without running anything again. */
  function reopen(entry: HistoryEntry) {
    setEarlier(history);
    evidence.set();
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
    evidence: evidence.state,
    history,
    start,
    calculateChurn,
    compareCountries,
    showCustomers,
    findContext,
    inspect,
    showEvidence,
    reopen,
  };
}
