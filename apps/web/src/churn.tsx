import { Figure } from './figure.tsx';
import { monthName } from './format.ts';
import { Step } from './path.tsx';
import { percent } from './trail-content.ts';
import type { PathStep } from './path-steps.ts';
import type { Investigation } from './use-investigation.ts';

export function Churn({
  investigation,
  step,
}: {
  investigation: Investigation;
  step: PathStep;
}) {
  const { churn } = investigation;
  const { answer } = churn;
  return (
    <Step
      step={step}
      state={churn}
      finding={
        answer &&
        `${answer.value.churnedCustomers} of ${answer.value.startingCustomers} customers left`
      }
    >
      {answer && (
        <>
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
                Of {answer.value.startingCustomers} customers paying in{' '}
                {monthName(answer.value.previousMonth)},{' '}
                {answer.value.churnedCustomers} paid nothing in{' '}
                {monthName(answer.value.currentMonth)}.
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
    </Step>
  );
}
