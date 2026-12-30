import { useRef, useState } from 'react';
import type {
  InvestigationOptions,
  QuestionFollowUp,
  QuestionResolution,
  SavedInvestigations,
} from '@executive-bi/schemas';
import { readHistory, resolveQuestion } from './client.ts';
import { CustomerPicker } from './customer-picker.tsx';
import { monthLabel } from './format.ts';
import { History } from './history.tsx';
import { linkedId } from './link.ts';
import { followUpQuestion } from './path-steps.ts';
import { Popover } from './popover.tsx';
import type { Investigation } from './use-investigation.ts';
import { useRequest } from './use-request.ts';

/** A question in the reader's words, and what it was read as, to check and run. */
export function QuestionBar({
  investigation,
  options,
  names,
  covered,
  onSignOut,
}: {
  investigation: Investigation;
  options: InvestigationOptions;
  names: ReadonlyMap<string, string>;
  /** Whether a sheet covers the page, so nothing here can be reached. */
  covered: boolean;
  onSignOut: () => void;
}) {
  const { busy, main, visit } = investigation;
  const history = useRequest<SavedInvestigations>();
  const months = [...options.months].reverse();
  // An open investigation sets the question until the reader edits it.
  const scope = main.answer?.answer.scope;
  const [edited, setEdited] = useState<{
    /** What was open when the question was edited. */
    visit: number | undefined;
    month: string;
    customers: readonly string[];
    /** A follow-up the typed question asked for. */
    followUp?: QuestionFollowUp | undefined;
  }>({
    visit: undefined,
    month: months.find((item) => item.available)?.month ?? '',
    customers: [],
  });
  const current =
    scope && edited.visit !== visit
      ? {
          month: scope.month,
          customers: scope.permittedCustomerIds,
          followUp: undefined,
        }
      : edited;
  const { month, customers, followUp } = current;
  const edit = (change: Partial<Omit<typeof edited, 'visit'>>) =>
    setEdited({ ...current, ...change, visit });
  const [text, setText] = useState('');
  const reading = useRequest<QuestionResolution>();
  const run = useRef<HTMLButtonElement>(null);
  async function ask(question: string) {
    setText(question);
    let read: QuestionResolution | undefined;
    const latest = await reading.run('Reading the question…', async () => {
      read = await resolveQuestion(question);
      const budget = read.modelBudgetSpent
        ? ' Today’s AI model limit is used up, so only the app’s own rules read this question.'
        : '';
      return {
        answer: read,
        message:
          read.status !== 'resolved'
            ? read.message + budget
            : read.readBy === 'model'
              ? `An AI model matched your question to the one below${read.unknownWords ? `, because the app does not know “${read.unknownWords}”` : ''}. Check it, then select Investigate.`
              : 'Read as the question below. Check it, then select Investigate.',
      };
    });
    if (!latest || read?.status !== 'resolved') return;
    edit({
      month: read.month,
      customers: read.customerIds,
      followUp: read.followUp,
    });
    run.current?.focus();
  }
  const { answer: resolution } = reading.state;
  const choices =
    resolution && resolution.status !== 'resolved' ? resolution.choices : [];
  return (
    <header className="question-bar" inert={covered}>
      <h1 className="sr-only">MRR analysis</h1>
      <form
        className="ask"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(text);
        }}
      >
        <input
          type="text"
          aria-label="Your question"
          placeholder="Ask about MRR or churn"
          required
          maxLength={1000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button disabled={busy || reading.state.busy}>Ask</button>
      </form>
      <div className="account">
        <Popover
          name="Past investigations"
          className="plain"
          label="Past investigations"
          onOpen={() =>
            void history.run('Loading…', async () => ({
              answer: await readHistory(),
              message: '',
            }))
          }
        >
          {(close) => (
            <History
              state={history.state}
              names={names}
              currentId={main.answer && main.id}
              onOpen={(id) => {
                close();
                // Following a link to the current address changes nothing.
                if (id === linkedId() && id !== main.id)
                  void investigation.open(id);
              }}
            />
          )}
        </Popover>
        <button type="button" className="plain" onClick={onSignOut}>
          Sign out
        </button>
      </div>
      <div className="reading" role="status">
        {reading.state.message && <p>{reading.state.message}</p>}
      </div>
      {choices.length > 0 && (
        <div
          className="next-questions"
          role="group"
          aria-label="Questions to ask instead"
        >
          {choices.map((choice) => (
            <button
              key={choice}
              type="button"
              disabled={busy}
              onClick={() => void ask(choice)}
            >
              {choice}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setEdited({ ...current, visit });
          reading.set();
          void investigation.start(month, customers, followUp);
        }}
      >
        <span className="phrase">
          Why did MRR change in{' '}
          <select
            className="pick"
            aria-label="Month"
            required
            value={month}
            disabled={busy}
            onChange={(event) => edit({ month: event.target.value })}
          >
            {months.map((item) => (
              <option
                key={item.month}
                value={item.month}
                disabled={!item.available}
              >
                {monthLabel(item.month)}
                {!item.available && ' (not enough data)'}
              </option>
            ))}
          </select>
        </span>
        <span className="phrase">
          for{' '}
          <CustomerPicker
            customers={options.customers}
            selected={customers}
            disabled={busy}
            onChange={(ids) => edit({ customers: ids })}
          />
        </span>
        {followUp && (
          <label className="then">
            <input
              type="checkbox"
              checked
              disabled={busy}
              onChange={() => edit({ followUp: undefined })}
            />
            Then: {followUpQuestion(followUp)}
          </label>
        )}
        <button ref={run} className="primary-button" disabled={busy || !month}>
          {busy ? 'Investigating…' : 'Investigate'}
        </button>
      </form>
      {main.message && (
        <p className="inline-status" role="status" aria-live="polite">
          {main.message}
        </p>
      )}
    </header>
  );
}
