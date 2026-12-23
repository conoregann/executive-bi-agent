import { Figure } from './figure.tsx';
import { customerScope } from './format.ts';
import { RequestStatus } from './request-status.tsx';
import { percent } from './trail-content.ts';
import type { Investigation } from './use-investigation.ts';

export function Churn({ investigation }: { investigation: Investigation }) {
  const { busy, churn, calculateChurn } = investigation;
  const { answer } = churn;
  return (
    <section
      className="result-section follow-section"
      aria-labelledby="churn-heading"
      aria-busy={busy}
    >
      <h2 id="churn-heading">Customer churn rate</h2>
      <button
        type="button"
        disabled={busy}
        onClick={() => void calculateChurn()}
      >
        Calculate customer churn
      </button>
      <RequestStatus state={churn} />
      {answer && (
        <>
          <p className="meta-line">
            {answer.value.previousMonth.slice(0, 7)} to{' '}
            {answer.value.currentMonth.slice(0, 7)} · Customers:{' '}
            {customerScope(answer.permittedCustomerIds)}
          </p>
          <div className="churn-highlight" aria-label="Customer churn result">
            <p className="churn-rate-value">
              {answer.value.rate === null ? (
                '—'
              ) : (
                <Figure
                  investigation={investigation}
                  target={{
                    investigationId: answer.investigationId,
                    evidenceId: answer.sourceEvidenceIds[2],
                    title: 'Where the churn rate comes from',
                    value: percent(answer.value.rate),
                  }}
                />
              )}
            </p>
            <div className="churn-rate-copy">
              <p className="churn-rate-label">Customer churn rate</p>
              <p className="churn-count">
                <strong>{answer.value.churnedCustomers}</strong> of{' '}
                <strong>{answer.value.startingCustomers}</strong> starting
                customers churned
              </p>
              {answer.value.rate === null && (
                <p className="meta-line">
                  Rate unavailable because there were no starting customers.
                </p>
              )}
            </div>
          </div>
          {answer.warnings.map((warning) => (
            <p className="data-note" key={warning}>
              {warning}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
