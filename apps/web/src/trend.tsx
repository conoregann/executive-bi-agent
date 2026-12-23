import { formatEur, type InvestigationAnswer } from '@executive-bi/schemas';
import { Figure } from './figure.tsx';
import { monthLabel, monthName } from './format.ts';
import type { Investigation } from './use-investigation.ts';

type Point = { month: string; cents: number; index: number };

/** One line of month-end MRR, broken where a month has no complete data. */
export function Trend({
  investigation,
  investigationId,
  trend: { data, sourceEvidenceId },
}: {
  investigation: Investigation;
  investigationId: string;
  trend: NonNullable<InvestigationAnswer['trend']>;
}) {
  const known = data.flatMap(({ month, mrrEurCents }, index) =>
    mrrEurCents === null ? [] : [{ month, cents: mrrEurCents, index }],
  );
  const lowest = Math.min(...known.map((point) => point.cents));
  const highest = Math.max(...known.map((point) => point.cents));
  const x = (index: number) => (index / (data.length - 1)) * 100;
  // Room is left above and below the line for its labels.
  const y = (cents: number) =>
    76 - ((cents - lowest) / (highest - lowest || 1)) * 52;
  const line = known
    .map(
      ({ cents, index }, at) =>
        `${known[at - 1]?.index === index - 1 ? 'L' : 'M'}${x(index)} ${y(cents)}`,
    )
    .join('');
  const gaps: [Point, Point][] = known.flatMap((point, at) => {
    const before = known[at - 1];
    return before && before.index < point.index - 1
      ? [[before, point] as [Point, Point]]
      : [];
  });
  const first = known[0]!;
  const last = known.at(-1)!;
  const top = known.find((point) => point.cents === highest)!;
  const figure = ({ month, cents }: Point) => (
    <Figure
      investigation={investigation}
      target={{
        investigationId,
        evidenceId: sourceEvidenceId,
        title: `MRR in ${monthLabel(month)}`,
        value: formatEur(cents),
        focus: { field: 'month', value: month },
      }}
    />
  );
  return (
    <section className="result-section" aria-labelledby="trend-heading">
      <h2 id="trend-heading">MRR since {monthLabel(data[0]!.month)}</h2>
      <div className="trend">
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {gaps.map(([from, to]) => (
            <path
              key={from.month}
              className="trend-gap"
              d={`M${x(from.index)} ${y(from.cents)}L${x(to.index)} ${y(to.cents)}`}
            />
          ))}
          <path className="trend-line" d={line} />
        </svg>
        <i
          className="trend-now"
          style={{ left: `${x(last.index)}%`, top: `${y(last.cents)}%` }}
        />
        {first !== top && (
          <span
            className="trend-label start below"
            style={{ left: 0, top: `${y(first.cents)}%` }}
          >
            {figure(first)}
          </span>
        )}
        {top !== last && (
          <span
            className={`trend-label above ${x(top.index) > 60 ? 'end' : 'start'}`}
            style={{ left: `${x(top.index)}%`, top: `${y(top.cents)}%` }}
          >
            {figure(top)} in {monthName(top.month)}
          </span>
        )}
        {gaps.map(([from, to]) => (
          <span
            key={from.month}
            className="trend-label middle below"
            style={{
              left: `${(x(from.index) + x(to.index)) / 2}%`,
              top: `${(y(from.cents) + y(to.cents)) / 2}%`,
            }}
          >
            No complete data
          </span>
        ))}
        <strong
          className="trend-label end below"
          style={{ left: '100%', top: `${y(last.cents)}%` }}
        >
          {figure(last)}
        </strong>
      </div>
      <p className="trend-axis">
        <span>{monthLabel(data[0]!.month)}</span>
        <span>{monthLabel(last.month)}</span>
      </p>
      <details className="supporting-details">
        <summary>All months</summary>
        <p className="meta-line">The chart’s scale does not start at zero.</p>
        <table>
          <caption className="sr-only">MRR at the end of each month</caption>
          <tbody>
            {[...data].reverse().map(({ month, mrrEurCents }, index) => (
              <tr key={month}>
                <th scope="row">{monthLabel(month)}</th>
                <td className="amount">
                  {mrrEurCents === null
                    ? 'No complete data'
                    : figure({
                        month,
                        cents: mrrEurCents,
                        index: data.length - 1 - index,
                      })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
