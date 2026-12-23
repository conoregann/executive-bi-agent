import { formatEur } from '@executive-bi/schemas';
import { useState } from 'react';
import { Figure } from './figure.tsx';
import { countryName, monthName } from './format.ts';
import { Step } from './path.tsx';
import type { PathStep } from './path-steps.ts';
import type { Investigation } from './use-investigation.ts';

export function Countries({
  investigation,
  step,
}: {
  investigation: Investigation;
  step: PathStep;
}) {
  const { busy, country, main, showCustomers } = investigation;
  const owned = main.answer?.owned === true;
  const { answer } = country;
  const [showAll, setShowAll] = useState(false);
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
              : `MRR in ${countryName(country)}`,
          value: formatEur(cents, { signed }),
          ...(country === undefined
            ? {}
            : { focus: { field: 'country', value: country } }),
        }}
      />
    );
  // Rows are ranked, largest fall first.
  const all = answer?.comparison.rows ?? [];
  const [largest] = all;
  const changed = all.filter((row) => row.mrrChangeEurCents !== 0);
  const rows = showAll ? all : changed;
  const unchanged = all.length - changed.length;
  return (
    <Step
      step={step}
      state={country}
      finding={
        answer &&
        (largest && largest.mrrChangeEurCents < 0
          ? `MRR fell most in ${countryName(largest.country)}`
          : 'MRR did not fall in any country')
      }
    >
      {answer && (
        <>
          <div
            className="table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Country comparison table"
          >
            <table className="my-4 w-full text-left">
              <caption className="sr-only">MRR by country</caption>
              <thead>
                <tr>
                  <th scope="col">Country</th>
                  <th scope="col" className="amount month-amount">
                    {monthName(answer.comparison.previousMonth)}
                  </th>
                  <th scope="col" className="amount month-amount">
                    {monthName(answer.comparison.currentMonth)}
                  </th>
                  <th scope="col" className="amount">
                    Change
                  </th>
                  <th scope="col">
                    <span className="sr-only">Customers</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.country ?? 'unassigned'}>
                    <th scope="row">
                      {row.country === null
                        ? 'No country'
                        : countryName(row.country)}
                    </th>
                    <td className="amount month-amount">
                      {figure(row.previousMrrEurCents, row.country)}
                    </td>
                    <td className="amount month-amount">
                      {figure(row.currentMrrEurCents, row.country)}
                    </td>
                    <td className="amount">
                      {figure(row.mrrChangeEurCents, row.country, true)}
                    </td>
                    <td>
                      {owned && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void showCustomers(row.country)}
                          aria-label={`Show customers in ${countryName(row.country)}`}
                        >
                          Show customers
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <td className="amount month-amount">
                    {figure(answer.comparison.previousMrrEurCents)}
                  </td>
                  <td className="amount month-amount">
                    {figure(answer.comparison.currentMrrEurCents)}
                  </td>
                  <td className="amount">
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
          {unchanged > 0 && (
            <button
              type="button"
              className="more"
              aria-expanded={showAll}
              onClick={() => setShowAll((value) => !value)}
            >
              {showAll ? 'Hide' : 'Show'} {unchanged}{' '}
              {unchanged === 1 ? 'country' : 'countries'} without a change
            </button>
          )}
          <ul>
            {answer.limitations.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </>
      )}
    </Step>
  );
}
