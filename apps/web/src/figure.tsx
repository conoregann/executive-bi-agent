import type { ReactNode } from 'react';
import type { Investigation, TrailTarget } from './use-investigation.ts';

/** A figure that opens the trail to its source. */
export function Figure({
  investigation: { trail, openTrail },
  target,
  className = '',
}: {
  investigation: Investigation;
  /** `value` is the figure as written; `claim` is the sentence it belongs to. */
  target: TrailTarget & { value: string };
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`figure ${className}`}
      title="Show where this comes from"
      data-opens="trail"
      aria-controls="trail"
      aria-expanded={JSON.stringify(trail) === JSON.stringify(target)}
      onClick={(event) => {
        // Safari does not focus a clicked button, and closing returns here.
        event.currentTarget.focus();
        void openTrail(target);
      }}
    >
      {target.value}
    </button>
  );
}

/** Makes the amounts in a sentence selectable, each with its own evidence. */
export function FigureText({
  investigation,
  text,
  targets,
}: {
  investigation: Investigation;
  text: string;
  /** One for each amount, in the order the sentence states them. */
  targets: readonly TrailTarget[];
}): ReactNode {
  let amount = 0;
  return text.split(/(−?€[\d,]+(?:\.\d+)?)/u).map((part, index) => {
    const target = index % 2 === 1 ? targets[amount++] : undefined;
    return target ? (
      <Figure
        key={index}
        investigation={investigation}
        target={{ ...target, value: part }}
      />
    ) : (
      part
    );
  });
}
