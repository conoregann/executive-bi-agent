import { formatEur } from '@executive-bi/schemas';
import { EvidenceButton } from './evidence.tsx';
import type { Investigation } from './use-investigation.ts';

export function Customers({ investigation }: { investigation: Investigation }) {
  const { busy, customers } = investigation;
  const { answer } = customers;
  const inspect = (evidenceId: string) =>
    void investigation.inspect(evidenceId, customers.id);
  return (
    <section
      id="customer-drilldown"
      aria-labelledby="customer-heading"
      aria-busy={busy}
      className="result-section customer-section"
    >
      <h2 id="customer-heading">Customer contributions</h2>
      <p role="status" aria-live="polite">
        {customers.message}
      </p>
      {answer && (
        <>
          <h3>
            {answer.contributions.country ?? 'Unassigned country'} ·{' '}
            {answer.contributions.previousMonth.slice(0, 7)} →{' '}
            {answer.contributions.currentMonth.slice(0, 7)}
          </h3>
          <div
            className="overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label="Customer contributions table"
          >
            <table className="my-4 w-full min-w-[620px] text-left">
              <caption className="text-left font-semibold">
                Five largest negative customer contributions (EUR)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Customer</th>
                  <th scope="col">Previous MRR</th>
                  <th scope="col">Current MRR</th>
                  <th scope="col">Contribution</th>
                  <th scope="col">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {answer.contributions.largestLosses.map((row) => (
                  <tr key={row.customerId}>
                    <th scope="row">
                      {row.customerName ?? row.customerId}
                      {row.customerName && (
                        <span className="meta-line"> {row.customerId}</span>
                      )}
                    </th>
                    <td>{formatEur(row.previousMrrEurCents)}</td>
                    <td>{formatEur(row.currentMrrEurCents)}</td>
                    <td>
                      {formatEur(row.mrrChangeEurCents, { signed: true })}
                    </td>
                    <td>
                      <EvidenceButton
                        onClick={() => inspect(answer.sourceEvidenceIds[2]!)}
                      >
                        Inspect contribution{' '}
                        {row.customerName ?? row.customerId}
                      </EvidenceButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {answer.contributions.largestLosses.length === 0 && (
            <p>No negative customer contributions in this country.</p>
          )}
          <dl>
            <dt>Positive offsets</dt>
            <dd>{formatEur(answer.contributions.positiveOffsetsEurCents)}</dd>
            <dt>Remaining net movement</dt>
            <dd>
              {formatEur(answer.contributions.remainingNetMovementEurCents)}
            </dd>
            <dt>Country MRR: previous → current</dt>
            <dd>
              {formatEur(answer.contributions.previousMrrEurCents)} →{' '}
              {formatEur(answer.contributions.currentMrrEurCents)}
            </dd>
            <dt>Country net movement</dt>
            <dd>{formatEur(answer.contributions.mrrChangeEurCents)}</dd>
          </dl>
          <EvidenceButton onClick={() => inspect(answer.sourceEvidenceIds[2]!)}>
            Inspect offsets, remainder and country totals
          </EvidenceButton>
          <ul>
            {answer.limitations.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <details className="supporting-details nested-details">
            <summary>Customer sources</summary>
            <div className="source-actions">
              {answer.sourceEvidenceIds.map((id) => (
                <EvidenceButton key={id} onClick={() => inspect(id)}>
                  Inspect customer evidence {id}
                </EvidenceButton>
              ))}
            </div>
          </details>
        </>
      )}
    </section>
  );
}
