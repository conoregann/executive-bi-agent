import { formatEur } from '@executive-bi/schemas';
import { EvidenceButton } from './evidence.tsx';
import { customerScope } from './format.ts';
import { RequestStatus } from './request-status.tsx';
import type { Investigation } from './use-investigation.ts';

export function Countries({ investigation }: { investigation: Investigation }) {
  const { busy, country, compareCountries, showCustomers, showEvidence } =
    investigation;
  const { answer } = country;
  const inspect = (evidenceId: string) =>
    void investigation.inspect(evidenceId, country.id);
  return (
    <section
      className="result-section follow-section"
      aria-labelledby="country-heading"
    >
      <h2 id="country-heading">Country comparison</h2>
      <button
        type="button"
        disabled={busy}
        onClick={() => void compareCountries()}
      >
        Break down by country
      </button>
      <RequestStatus state={country} />
      {answer && (
        <>
          <p className="meta-line">
            Previous month: {answer.comparison.previousMonth.slice(0, 7)} ·
            Current month: {answer.comparison.currentMonth.slice(0, 7)} ·
            Customers: {customerScope(answer.permittedCustomerIds)}
          </p>
          <div
            className="table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Country comparison table"
          >
            <table className="my-4 w-full text-left">
              <caption className="text-left font-semibold">
                Country MRR comparison (EUR)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Country</th>
                  <th scope="col">Previous MRR</th>
                  <th scope="col">Current MRR</th>
                  <th scope="col">Change</th>
                  <th scope="col">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {answer.comparison.rows.map((row) => (
                  <tr key={row.country ?? 'unassigned'}>
                    <th scope="row">{row.country ?? 'Unassigned country'}</th>
                    <td>{formatEur(row.previousMrrEurCents)}</td>
                    <td>{formatEur(row.currentMrrEurCents)}</td>
                    <td>
                      {formatEur(row.mrrChangeEurCents, { signed: true })}
                    </td>
                    <td>
                      <EvidenceButton
                        onClick={() => inspect(answer.sourceEvidenceIds[2]!)}
                      >
                        Inspect country {row.country ?? 'unassigned'}
                      </EvidenceButton>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void showCustomers(row.country)}
                        aria-label={`Show accounts for ${row.country ?? 'unassigned country'}`}
                        aria-controls="customer-drilldown"
                      >
                        Show accounts
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <td>{formatEur(answer.comparison.previousMrrEurCents)}</td>
                  <td>{formatEur(answer.comparison.currentMrrEurCents)}</td>
                  <td>
                    {formatEur(answer.comparison.mrrChangeEurCents, {
                      signed: true,
                    })}
                  </td>
                  <td>
                    <EvidenceButton
                      onClick={() => inspect(answer.sourceEvidenceIds[2]!)}
                    >
                      Inspect country total
                    </EvidenceButton>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <ul>
            {answer.limitations.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <details className="supporting-details nested-details">
            <summary>Country sources</summary>
            <div className="source-actions">
              {answer.evidence.map((item) => (
                <EvidenceButton
                  key={item.evidenceId}
                  onClick={() => inspect(item.evidenceId)}
                >
                  Inspect country evidence {item.evidenceId}
                </EvidenceButton>
              ))}
              {answer.parentEvidence.map((item) => (
                <EvidenceButton
                  key={`parent-${item.evidenceId}`}
                  onClick={() => showEvidence(item)}
                >
                  Inspect parent MRR total {item.evidenceId}
                </EvidenceButton>
              ))}
            </div>
          </details>
        </>
      )}
    </section>
  );
}
