import type { ReactNode } from 'react';
import type { InvestigationAnswer } from '@executive-bi/schemas';
import { Churn } from './churn.tsx';
import { Context } from './context.tsx';
import { CopyMarkdownButton } from './copy-markdown.tsx';
import { Countries } from './countries.tsx';
import { Customers } from './customers.tsx';
import { EvidenceButton, EvidenceLinks } from './evidence.tsx';
import { citationLabel, customerScope, monthLabel } from './format.ts';
import { MarkdownContent } from './markdown.tsx';
import { PlanChart } from './plan-chart.tsx';
import { PlanTrail, Sources } from './sources.tsx';
import type { Investigation, MrrRecord } from './use-investigation.ts';
import { Waterfall } from './waterfall.tsx';

type Claim =
  InvestigationAnswer['answer'] | InvestigationAnswer['drivers'][number];

/** One completed investigation, with its follow-ups in reading order. */
export function InvestigationView({
  investigation,
  record,
  answer,
}: {
  investigation: Investigation;
  record: MrrRecord;
  answer: InvestigationAnswer;
}) {
  const { customers } = investigation;
  const inspect = (evidenceId: string) =>
    void investigation.inspect(evidenceId, record.investigationId);
  const citations = (evidenceIds: readonly string[]) => (
    <EvidenceLinks>
      {evidenceIds.map((id) => (
        <EvidenceButton key={id} onClick={() => inspect(id)}>
          {citationLabel(answer, id)}
        </EvidenceButton>
      ))}
    </EvidenceLinks>
  );
  return (
    <article className="results" aria-label="Executive answer">
      <section className="result-hero">
        <h2>Answer</h2>
        <dl className="scope">
          <div>
            <dt>Reporting month</dt>
            <dd>{monthLabel(answer.scope.month)}</dd>
          </div>
          <div>
            <dt>Comparison</dt>
            <dd>Previous month</dd>
          </div>
          <div>
            <dt>Customers</dt>
            <dd>{customerScope(answer.scope.permittedCustomerIds)}</dd>
          </div>
        </dl>
        <ClaimText claim={answer.answer} citations={citations} />
      </section>
      {answer.waterfall && (
        <Waterfall waterfall={answer.waterfall} onInspect={inspect} />
      )}
      <div className="analysis-grid">
        <section className="result-section drivers-section">
          <h2>Drivers</h2>
          {answer.drivers.length ? (
            answer.drivers.map((item, index) => (
              <ClaimText key={index} claim={item} citations={citations} />
            ))
          ) : (
            <p>No negative customer movements were found.</p>
          )}
        </section>
        <PlanChart chart={answer.chart} onInspect={inspect} />
      </div>
      <section className="result-section context-section">
        <h2>Context</h2>
        {answer.context.length ? (
          answer.context.map((item, index) => (
            <div className="claim context-claim" key={index}>
              <MarkdownContent text={item.text} />
              <CopyMarkdownButton text={item.text} />
              {citations(item.evidenceIds)}
            </div>
          ))
        ) : (
          <p>No scoped company context was retrieved.</p>
        )}
      </section>
      <section className="result-section next-section">
        <h2>Recommended next step</h2>
        <p>{answer.recommendedNextStep.text}</p>
        <p className="meta-line">Owner: {answer.recommendedNextStep.owner}</p>
      </section>
      <Churn investigation={investigation} />
      <Countries investigation={investigation} />
      {(customers.message || customers.answer) && (
        <Customers investigation={investigation} />
      )}
      <Context investigation={investigation} />
      <Sources answer={answer} inspect={inspect} />
      <PlanTrail record={record} answer={answer} inspect={inspect} />
    </article>
  );
}

function ClaimText({
  claim,
  citations,
}: {
  claim: Claim;
  citations: (evidenceIds: readonly string[]) => ReactNode;
}) {
  return (
    <div className="claim">
      <small>{claim.classification.replaceAll('_', ' ')}</small>
      <p>{claim.text}</p>
      {citations(claim.evidenceIds)}
    </div>
  );
}
