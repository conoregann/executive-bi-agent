import { EvidenceButton, EvidenceLinks } from './evidence.tsx';
import { customerScope } from './format.ts';
import { RequestStatus } from './request-status.tsx';
import type { Investigation } from './use-investigation.ts';

export function Churn({ investigation }: { investigation: Investigation }) {
  const { busy, churn, calculateChurn } = investigation;
  const { answer } = churn;
  const inspect = (evidenceId: string) =>
    void investigation.inspect(evidenceId, churn.id);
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
              {answer.value.rate === null
                ? '—'
                : `${(answer.value.rate * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`}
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
          <EvidenceLinks>
            <p className="meta-line">
              Source status:{' '}
              {answer.evidence
                .filter((item) => item.type === 'metric_query')
                .map(
                  (item) =>
                    `${String(item.scope.month).slice(0, 7)} ${(item.scope.sourceStatus as string | undefined) ?? 'unknown'}`,
                )
                .join(' · ')}
            </p>

            {answer.sourceEvidenceIds.map((id) => {
              const item = answer.evidence.find(
                (candidate) => candidate.evidenceId === id,
              );
              const label =
                item?.type === 'metric_query'
                  ? `Inspect churn query · ${String(item.scope.month).slice(0, 7)}`
                  : 'Inspect churn calculation';
              return (
                <EvidenceButton key={id} onClick={() => inspect(id)}>
                  {label}
                </EvidenceButton>
              );
            })}
          </EvidenceLinks>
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
