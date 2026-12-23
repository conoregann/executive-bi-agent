import { formatEur, type InvestigationAnswer } from '@executive-bi/schemas';
import type { CSSProperties } from 'react';
import { Figure } from './figure.tsx';
import type { Investigation, TrailTarget } from './use-investigation.ts';

const MOVEMENTS = [
  ['Churn', 'Left', 'No MRR at month end'],
  ['Contraction', 'Paid less', 'Less MRR than before'],
  ['Expansion', 'Paid more', 'More MRR than before'],
  ['New', 'New or returning', 'No MRR the month before'],
] as const;

/** Losses and gains on one scale, from a shared zero line. */
export function Movement({
  investigation,
  investigationId,
  waterfall: { data, changeEurCents, sourceEvidenceId },
  change,
}: {
  investigation: Investigation;
  investigationId: string;
  waterfall: NonNullable<InvestigationAnswer['waterfall']>;
  /** The trail of the change in the headline. */
  change: TrailTarget | undefined;
}) {
  const rows = MOVEMENTS.map(([label, name, detail]) => ({
    name,
    detail,
    cents: data.find((row) => row.label === label)?.valueEurCents ?? 0,
    target: {
      investigationId,
      evidenceId: sourceEvidenceId,
      title: `How much came from: ${name.toLowerCase()}`,
    },
  }));
  const all = [
    ...rows,
    {
      name: 'Net change',
      detail: undefined,
      cents: changeEurCents,
      target: change,
    },
  ];
  const lowest = Math.min(0, ...all.map((row) => row.cents));
  const highest = Math.max(0, ...all.map((row) => row.cents));
  const share = (cents: number) =>
    `${(Math.abs(cents) / (highest - lowest || 1)) * 100}%`;
  return (
    <section className="result-section" aria-labelledby="movement-heading">
      <h2 id="movement-heading">
        {changeEurCents < 0
          ? 'Losses outweighed gains'
          : changeEurCents > 0
            ? 'Gains outweighed losses'
            : 'Gains and losses balanced out'}
      </h2>
      <ul
        className="movement"
        style={{ '--zero': share(lowest) } as CSSProperties}
      >
        {all.map(({ name, detail, cents, target }) => {
          const value = formatEur(cents, { signed: true });
          const tone = cents < 0 ? 'loss' : cents > 0 ? 'gain' : '';
          return (
            <li key={name} className={detail ? undefined : 'total'}>
              <span className="movement-name">
                {name}
                {detail && <small>{detail}</small>}
              </span>
              <span className="movement-track" aria-hidden="true">
                <i
                  className={cents < 0 ? 'down' : 'up'}
                  style={{ width: share(cents) }}
                />
              </span>
              {target ? (
                <Figure
                  className={tone}
                  investigation={investigation}
                  target={{ ...target, value }}
                />
              ) : (
                <span className={tone}>{value}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
