import { formatEur } from '@executive-bi/schemas';
import { Figure } from './figure.tsx';
import { customerScope } from './format.ts';
import { RequestStatus } from './request-status.tsx';
import type { Investigation } from './use-investigation.ts';

export function Countries({ investigation }: { investigation: Investigation }) {
  const { busy, country, compareCountries, showCustomers } = investigation;
  const { answer } = country;
  const figure = (cents: number, country?: string | null, signed = false) =>
    answer && (
      <Figure
        investigation={investigation}
        target={{
          investigationId: answer.investigationId,
          evidenceId: answer.sourceEvidenceIds[2]!,
          title:
            country === undefined
              ? 'MRR in all countries'
              : `MRR in ${country ?? 'no country'}`,
          value: formatEur(cents, { signed }),
          ...(country === undefined
            ? {}
            : { focus: { field: 'country', value: country } }),
        }}
      />
    );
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
                  <th scope="col">Customers</th>
                </tr>
              </thead>
              <tbody>
                {answer.comparison.rows.map((row) => (
                  <tr key={row.country ?? 'unassigned'}>
                    <th scope="row">{row.country ?? 'Unassigned country'}</th>
                    <td>{figure(row.previousMrrEurCents, row.country)}</td>
                    <td>{figure(row.currentMrrEurCents, row.country)}</td>
                    <td>{figure(row.mrrChangeEurCents, row.country, true)}</td>
                    <td>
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
                  <td>{figure(answer.comparison.previousMrrEurCents)}</td>
                  <td>{figure(answer.comparison.currentMrrEurCents)}</td>
                  <td>
                    {figure(
                      answer.comparison.mrrChangeEurCents,
                      undefined,
                      true,
                    )}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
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
