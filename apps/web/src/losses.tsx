import { formatEur, type InvestigationAnswer } from '@executive-bi/schemas';
import type { ReactNode } from 'react';
import { Figure } from './figure.tsx';
import { monthName } from './format.ts';
import type { Investigation } from './use-investigation.ts';

/** The customers behind the losses, largest first. */
export function Losses({
  investigation,
  investigationId,
  drivers,
  previousMonth,
  children,
}: {
  investigation: Investigation;
  investigationId: string;
  drivers: InvestigationAnswer['drivers'];
  previousMonth: string;
  /** Questions that extend this finding. */
  children: ReactNode;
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
              {drivers.map((driver) => {
                const name = driver.customerName ?? driver.customerId;
                const figure = (cents: number, className?: string) => (
                  <Figure
                    className={className}
                    investigation={investigation}
                    target={{
                      investigationId,
                      evidenceId: driver.evidenceIds[0]!,
                      title: name,
                      claim: driver.text,
                      value: formatEur(cents),
                      focus: { field: 'customerId', value: driver.customerId },
                    }}
                  />
                );
                return (
                  <tr key={driver.customerId}>
                    <th scope="row">
                      {name}
                      {driver.customerName && (
                        <small>{driver.customerId}</small>
                      )}
                    </th>
                    <td>
                      {driver.movement === 'churn' ? 'Left' : 'Paid less'}
                    </td>
                    <td className="amount previous-amount">
                      {figure(driver.previousMrrEurCents)}
                    </td>
                    <td className="amount">
                      {figure(driver.mrrChangeEurCents, 'loss')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      {children}
    </section>
  );
}
