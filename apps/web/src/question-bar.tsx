import { useState } from 'react';
import type { InvestigationOptions } from '@executive-bi/schemas';
import { CustomerPicker } from './customer-picker.tsx';
import { monthLabel } from './format.ts';
import { History } from './history.tsx';
import { Popover } from './popover.tsx';
import type { Investigation } from './use-investigation.ts';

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
  const { busy, main, history } = investigation;
  const months = [...options.months].reverse();
  const [month, setMonth] = useState(
    months.find((item) => item.available)?.month ?? '',
  );
  const [customers, setCustomers] = useState<readonly string[]>([]);
  return (
    <header className="question-bar" inert={covered}>
      <h1 className="sr-only">MRR analysis</h1>
      <form
        onSubmit={(event) => {
          event.preventDefault();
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
            onChange={(event) => setMonth(event.target.value)}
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
            onChange={setCustomers}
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
        >
          {(close) => (
            <History
              history={history}
              names={names}
              currentId={main.answer && main.id}
              busy={busy}
              onReopen={(entry) => {
                const { scope } = entry.main.answer.answer;
                investigation.reopen(entry);
                setMonth(scope.month);
                setCustomers(scope.permittedCustomerIds);
                close();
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
