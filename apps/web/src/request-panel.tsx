import { useState } from 'react';
import { History } from './history.tsx';
import type { Investigation } from './use-investigation.ts';

export function RequestPanel({
  investigation,
  open,
}: {
  investigation: Investigation;
  open: boolean;
}) {
  const { busy, main, history } = investigation;
  const [month, setMonth] = useState('2026-08');
  const [customers, setCustomers] = useState('');
  return (
    <section
      className="request-panel"
      id="request-panel"
      aria-labelledby="request-heading"
      aria-hidden={!open}
      inert={!open}
    >
      <div className="panel-heading">
        <h2 id="request-heading">New investigation</h2>
      </div>
      <form
        className="request-form"
        onSubmit={(event) => {
          event.preventDefault();
          void investigation.start(month, customers);
        }}
      >
        <label className="field-label">
          Reporting month
          <input
            required
            type="month"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
            disabled={busy}
          />
        </label>
        <label className="field-label">
          Customer IDs (optional)
          <input
            value={customers}
            onChange={(event) => setCustomers(event.target.value)}
            placeholder="cust_acme, cust_beta"
            aria-describedby="scope-help"
            disabled={busy}
          />
        </label>
        <p id="scope-help" className="field-help">
          Comma-separated IDs. Leave blank for all customers in your access
          scope.
        </p>
        <button className="primary-button" disabled={busy}>
          {busy ? 'Investigating…' : 'Investigate MRR'}
        </button>
      </form>
      {main.message && (
        <p className="inline-status" role="status" aria-live="polite">
          {main.message}
        </p>
      )}
      <p className="panel-footnote">Available: July–August 2026.</p>
      <History
        history={history}
        currentId={main.answer && main.id}
        busy={busy}
        onReopen={(entry) => {
          const { scope } = entry.main.answer.answer;
          investigation.reopen(entry);
          setMonth(scope.month.slice(0, 7));
          setCustomers(scope.permittedCustomerIds.join(', '));
        }}
      />
    </section>
  );
}
