import {
  previousMonthOf,
  type InvestigationAnswer,
} from '@executive-bi/schemas';
import { Churn } from './churn.tsx';
import { Context } from './context.tsx';
import { CopyMarkdownButton } from './copy-markdown.tsx';
import { Countries } from './countries.tsx';
import { Customers } from './customers.tsx';
import { EvidenceButton, EvidenceLinks } from './evidence.tsx';
import { citationLabel, customerScope, monthLabel } from './format.ts';
import { Losses } from './losses.tsx';
import { MarkdownContent } from './markdown.tsx';
import { PlanChart } from './plan-chart.tsx';
import { PlanTrail, Sources } from './sources.tsx';
import type { Investigation, MrrRecord } from './use-investigation.ts';
import { Waterfall } from './waterfall.tsx';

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
  const previousMonth = previousMonthOf(answer.scope.month);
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
        <dl className="scope">
          <div>
            <dt>Reporting month</dt>
            <dd>{monthLabel(answer.scope.month)}</dd>
          </div>
          <div>
            <dt>Compared with</dt>
            <dd>{monthLabel(previousMonth)}</dd>
          </div>
          <div>
            <dt>Customers</dt>
            <dd>{customerScope(answer.scope.permittedCustomerIds)}</dd>
          </div>
        </dl>
        <h2 className="headline">{answer.answer.text.replace(/\.$/u, '')}</h2>
        <p className="lede">{answer.summary.text}</p>
        {citations([
          ...new Set([
            ...answer.answer.evidenceIds,
            ...answer.summary.evidenceIds,
          ]),
        ])}
      </section>
      <Losses
        drivers={answer.drivers}
        previousMonth={previousMonth}
        citations={citations}
      />
      {answer.unknowns.length > 0 && (
        <section className="result-section">
          <h2>What we still don’t know</h2>
          <ul>
            {answer.unknowns.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </section>
      )}
      <section className="result-section next-section">
        <h2>Recommended next step</h2>
        <p>{answer.recommendedNextStep.text}</p>
        <p className="meta-line">Owner: {answer.recommendedNextStep.owner}</p>
      </section>
      {answer.waterfall && (
        <Waterfall waterfall={answer.waterfall} onInspect={inspect} />
      )}
      <PlanChart chart={answer.chart} onInspect={inspect} />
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
