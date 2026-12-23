import { formatEur } from '@executive-bi/schemas';
import { reasonQuestions } from './context.tsx';
import { Figure } from './figure.tsx';
import { countryName, monthName } from './format.ts';
import { NextQuestions, Step } from './path.tsx';
import type { PathStep } from './path-steps.ts';
import type { Investigation } from './use-investigation.ts';

export function Customers({
  investigation,
  step,
}: {
  investigation: Investigation;
  step: PathStep;
}) {
  const { customers } = investigation;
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
            : `MRR in ${countryName(answer.contributions.country)}`,
          value: formatEur(cents, { signed }),
          ...(row
            ? { focus: { field: 'customerId', value: row.customerId } }
            : {}),
        }}
      />
    );
  const losses = answer?.contributions.largestLosses;
  return (
    <Step
      step={step}
      state={customers}
      finding={
        answer &&
        losses &&
        (losses[0]
          ? `${losses[0].customerName ?? losses[0].customerId} lost the most in ${countryName(answer.contributions.country)}`
          : `No customer lost MRR in ${countryName(answer.contributions.country)}`)
      }
    >
      {answer && losses && (
        <>
          {losses.length > 0 && (
            <div
              className="overflow-x-auto"
              tabIndex={0}
              role="region"
              aria-label="Customer contributions table"
            >
              <table className="my-4 w-full text-left">
                <caption className="sr-only">
                  Five largest losses in{' '}
                  {countryName(answer.contributions.country)}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Customer</th>
                    <th scope="col" className="amount month-amount">
                      {monthName(answer.contributions.previousMonth)}
                    </th>
                    <th scope="col" className="amount month-amount">
                      {monthName(answer.contributions.currentMonth)}
                    </th>
                    <th scope="col" className="amount">
                      Change
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {losses.map((row) => (
                    <tr key={row.customerId}>
                      <th scope="row">
                        {row.customerName ?? row.customerId}
                        {row.customerName && <small>{row.customerId}</small>}
                      </th>
                      <td className="amount month-amount">
                        {figure(row.previousMrrEurCents, false, row)}
                      </td>
                      <td className="amount month-amount">
                        {figure(row.currentMrrEurCents, false, row)}
                      </td>
                      <td className="amount">
                        {figure(row.mrrChangeEurCents, true, row)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <dl>
            <dt>Gains</dt>
            <dd>
              {figure(answer.contributions.positiveOffsetsEurCents, true)}
            </dd>
            <dt>Losses beyond the five largest</dt>
            <dd>
              {figure(answer.contributions.remainingNetMovementEurCents, true)}
            </dd>
            <dt>MRR in {monthName(answer.contributions.previousMonth)}</dt>
            <dd>{figure(answer.contributions.previousMrrEurCents)}</dd>
            <dt>MRR in {monthName(answer.contributions.currentMonth)}</dt>
            <dd>{figure(answer.contributions.currentMrrEurCents)}</dd>
            <dt>Change</dt>
            <dd>{figure(answer.contributions.mrrChangeEurCents, true)}</dd>
          </dl>
          <ul>
            {answer.limitations.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          {losses.length > 0 && (
            <NextQuestions
              investigation={investigation}
              from="customers"
              questions={reasonQuestions(investigation, 'customers').slice(
                0,
                1,
              )}
            />
          )}
        </>
      )}
    </Step>
  );
}
