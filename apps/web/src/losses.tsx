import { formatEur, type InvestigationAnswer } from '@executive-bi/schemas';
import type { ReactNode } from 'react';
import { monthName } from './format.ts';

/** The customers behind the losses, largest first. */
export function Losses({
  drivers,
  previousMonth,
  citations,
}: {
  drivers: InvestigationAnswer['drivers'];
  previousMonth: string;
  citations: (evidenceIds: readonly string[]) => ReactNode;
}) {
  return (
    <section className="result-section losses" aria-labelledby="losses-heading">
      <h2 id="losses-heading">
        {drivers.length === 5
          ? 'Five largest losses'
          : 'Customers who left or paid less'}
      </h2>
      {drivers.length === 0 ? (
        <p>No customer left or paid less.</p>
      ) : (
        <>
          <table aria-labelledby="losses-heading">
            <thead>
              <tr>
                <th scope="col">Customer</th>
                <th scope="col">What happened</th>
                <th scope="col" className="amount previous-amount">
                  {monthName(previousMonth)} MRR
                </th>
                <th scope="col" className="amount">
                  Change
                </th>
              </tr>
            </thead>
            <tbody>
              {drivers.map((driver) => (
                <tr key={driver.customerId}>
                  <th scope="row">
                    {driver.customerName ?? driver.customerId}
                    {driver.customerName && <small>{driver.customerId}</small>}
                  </th>
                  <td>{driver.movement === 'churn' ? 'Left' : 'Paid less'}</td>
                  <td className="amount previous-amount">
                    {formatEur(driver.previousMrrEurCents)}
                  </td>
                  <td className="amount loss">
                    {formatEur(driver.mrrChangeEurCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {citations(drivers[0]!.evidenceIds)}
        </>
      )}
    </section>
  );
}
