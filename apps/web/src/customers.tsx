import { formatEur } from '@executive-bi/schemas';
import { Figure } from './figure.tsx';
import type { Investigation } from './use-investigation.ts';

export function Customers({ investigation }: { investigation: Investigation }) {
  const { busy, customers } = investigation;
  const { answer } = customers;
  const figure = (
    cents: number,
    signed = false,
    row?: { customerId: string; customerName?: string | undefined },
  ) =>
    answer && (
      <Figure
        investigation={investigation}
        target={{
          investigationId: answer.investigationId,
          evidenceId: answer.sourceEvidenceIds[2]!,
          title: row
            ? (row.customerName ?? row.customerId)
            : `MRR in ${answer.contributions.country ?? 'no country'}`,
          value: formatEur(cents, { signed }),
          ...(row
            ? { focus: { field: 'customerId', value: row.customerId } }
            : {}),
        }}
      />
    );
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
                    <td>{figure(row.previousMrrEurCents, false, row)}</td>
                    <td>{figure(row.currentMrrEurCents, false, row)}</td>
                    <td>{figure(row.mrrChangeEurCents, true, row)}</td>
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
            <dd>
              {figure(answer.contributions.positiveOffsetsEurCents, true)}
            </dd>
            <dt>Remaining net movement</dt>
            <dd>
              {figure(answer.contributions.remainingNetMovementEurCents, true)}
            </dd>
            <dt>Country MRR: previous → current</dt>
            <dd>
              {figure(answer.contributions.previousMrrEurCents)} →{' '}
              {figure(answer.contributions.currentMrrEurCents)}
            </dd>
            <dt>Country net movement</dt>
            <dd>{figure(answer.contributions.mrrChangeEurCents, true)}</dd>
          </dl>
          <ul>
            {answer.limitations.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
