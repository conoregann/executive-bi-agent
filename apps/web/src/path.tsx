import { useEffect, useRef, type ReactNode } from 'react';
import { RequestStatus } from './request-status.tsx';
import type { PathStep } from './path-steps.ts';
import type { Investigation } from './use-investigation.ts';
import type { RequestState } from './use-request.ts';

/** A question that can follow a finding. */
export type NextQuestion = { text: string; ask: () => Promise<void> };

const headingId = ({ kind }: PathStep) => `step-${kind}`;

/** Questions that extend a finding, without those already answered from it. */
export function NextQuestions({
  investigation,
  from,
  questions,
}: {
  investigation: Investigation;
  from: PathStep['from'];
  questions: readonly NextQuestion[];
}) {
  const { path, busy, main } = investigation;
  const open = questions.filter(
    ({ text }) =>
      !path.some((step) => {
        const state = investigation[step.kind];
        return (
          step.from === from &&
          step.question === text &&
          (state.busy || state.answer !== undefined)
        );
      }),
  );
  // Someone reading a shared investigation cannot add to it.
  if (open.length === 0 || !main.answer?.owned) return null;
  return (
    <div className="next-questions" role="group" aria-label="Next questions">
      {open.map(({ text, ask }) => (
        <button
          key={text}
          type="button"
          disabled={busy}
          onClick={() => void ask()}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** One follow-up on the path: its question, then its finding as the heading. */
export function Step({
  step,
  state,
  finding,
  children,
}: {
  step: PathStep;
  state: RequestState<unknown>;
  finding: string | undefined;
  children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const isNew = useRef(state.busy);
  useEffect(() => {
    // A step from the history is already finished, so it takes no focus.
    if (isNew.current) heading.current?.focus();
  }, []);
  return (
    <li>
      <section aria-labelledby={headingId(step)} aria-busy={state.busy}>
        {finding && <p className="step-question">{step.question}</p>}
        <h2 id={headingId(step)} ref={heading} tabIndex={-1}>
          {finding ?? step.question}
        </h2>
        <RequestStatus state={state} />
        {children}
      </section>
    </li>
  );
}

/** The route from the answer to here. Selecting a step moves to it. */
export function PathOverview({ path }: { path: readonly PathStep[] }) {
  if (path.length === 0) return null;
  return (
    <nav className="path-overview" aria-label="Investigation path">
      <ol>
        <li>Answer</li>
        {path.map((step) => (
          <li key={step.id}>
            <button
              type="button"
              onClick={() => document.getElementById(headingId(step))?.focus()}
            >
              {step.label}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
