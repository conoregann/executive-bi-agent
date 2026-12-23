import type { InvestigationAnswer } from '@executive-bi/schemas';
import { EvidenceButton } from './evidence.tsx';
import { citationLabel } from './format.ts';
import type { MrrRecord } from './use-investigation.ts';

type Props = {
  answer: InvestigationAnswer;
  inspect: (evidenceId: string) => void;
};

export function Sources({ answer, inspect }: Props) {
  return (
    <details className="supporting-details">
      <summary>
        Sources & limitations <span>{answer.evidence.length} sources</span>
      </summary>
      <section className="supporting-section">
        <h2>Limitations</h2>
        <ul>
          {answer.limitations.map((text, index) => (
            <li key={index}>{text}</li>
          ))}
        </ul>
      </section>
      <section className="supporting-section">
        <h2>Evidence</h2>
        <ul className="list-disc pl-5 [&>li]:mb-3.5 [&_span]:block [&_span]:text-[0.85rem] [&_span]:[overflow-wrap:anywhere]">
          {answer.evidence.map((item) => (
            <li key={item.evidenceId}>
              <EvidenceButton onClick={() => inspect(item.evidenceId)}>
                {citationLabel(answer, item.evidenceId)}
              </EvidenceButton>
              <span>
                {item.type.replaceAll('_', ' ')} · {item.sourceRef} ·
                {item.sourceStatus ? ` Source: ${item.sourceStatus} ·` : ''}{' '}
                Freshness: {item.freshness}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </details>
  );
}

/** The stored plan and what it cited, not live progress. */
export function PlanTrail({
  record,
  answer,
  inspect,
}: Props & { record: MrrRecord }) {
  return (
    <details className="supporting-details trail-details">
      <summary className="cursor-pointer font-semibold">
        How this answer was generated
      </summary>
      <dl className="trail-meta">
        <div>
          <dt>Investigation</dt>
          <dd>{record.investigationId}</dd>
        </div>
        <div>
          <dt>Outcome</dt>
          <dd>
            <span className="outcome-pill">{record.status}</span>
          </dd>
        </div>
      </dl>
      <p className="trail-intro">Steps ran in this order:</p>
      <ol className="list-decimal pl-5">
        {record.plan.steps.map((step) => (
          <li key={step}>{step.replaceAll('_', ' ')}</li>
        ))}
      </ol>
      <h3>Supporting cited evidence</h3>
      <ul>
        {answer.evidence.map((item) => (
          <li key={item.evidenceId}>
            <span className="[overflow-wrap:anywhere]">
              {item.sourceRef} ·{' '}
            </span>
            <EvidenceButton onClick={() => inspect(item.evidenceId)}>
              Inspect trail ·{' '}
              {citationLabel(answer, item.evidenceId).replace(/^Inspect /, '')}
            </EvidenceButton>
          </li>
        ))}
      </ul>
    </details>
  );
}
