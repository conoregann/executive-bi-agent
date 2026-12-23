import { useState } from 'react';
import type {
  InvestigationOptions,
  SavedInvestigations,
} from '@executive-bi/schemas';
import { readHistory } from './client.ts';
import { CustomerPicker } from './customer-picker.tsx';
import { monthLabel } from './format.ts';
import { History } from './history.tsx';
import { linkedId } from './link.ts';
import { Popover } from './popover.tsx';
import type { Investigation } from './use-investigation.ts';
import { useRequest } from './use-request.ts';

/** The question, with its month and customers as controls in the sentence. */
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
  }>({
    visit: undefined,
    month: months.find((item) => item.available)?.month ?? '',
    customers: [],
  });
  const current =
    scope && edited.visit !== visit
      ? { month: scope.month, customers: scope.permittedCustomerIds }
      : edited;
  const { month, customers } = current;
  const edit = (change: { month: string } | { customers: readonly string[] }) =>
    setEdited({ ...current, ...change, visit });
  return (
    <header className="question-bar" inert={covered}>
      <h1 className="sr-only">MRR analysis</h1>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setEdited({ ...current, visit });
          void investigation.start(month, customers);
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
        <button className="primary-button" disabled={busy || !month}>
          {busy ? 'Investigating…' : 'Investigate'}
        </button>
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
      {main.message && (
        <p className="inline-status" role="status" aria-live="polite">
          {main.message}
        </p>
      )}
    </header>
  );
}
