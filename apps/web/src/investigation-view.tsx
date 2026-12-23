import {
  previousMonthOf,
  type InvestigationAnswer,
} from '@executive-bi/schemas';
import { Churn } from './churn.tsx';
import { Context, reasonQuestions } from './context.tsx';
import { CopyMarkdownButton } from './copy-markdown.tsx';
import { Countries } from './countries.tsx';
import { Customers } from './customers.tsx';
import { EvidenceButton, EvidenceLinks } from './evidence.tsx';
import { FigureText } from './figure.tsx';
import { citationLabel, customerScope, monthLabel } from './format.ts';
import { Losses } from './losses.tsx';
import { MarkdownContent } from './markdown.tsx';
import { Movement } from './movement.tsx';
import { NextQuestions, PathOverview } from './path.tsx';
import { churnStep, countryStep } from './path-steps.ts';
import { PlanChart } from './plan-chart.tsx';
import { Share } from './share.tsx';
import { PlanTrail, Sources } from './sources.tsx';
import { Trend } from './trend.tsx';
import {
  headlineTarget,
  type Investigation,
  type MrrRecord,
} from './use-investigation.ts';

/** One completed investigation, with its follow-ups in reading order. */
export function InvestigationView({
  investigation,
  record,
  answer,
  owned,
  shared,
  customerNames,
}: {
  investigation: Investigation;
  customerNames: ReadonlyMap<string, string>;
  record: MrrRecord;
  answer: InvestigationAnswer;
  owned: boolean;
  shared: boolean;
}) {
  const { path, calculateChurn, compareCountries } = investigation;
  const previousMonth = previousMonthOf(answer.scope.month);
  const { investigationId } = record;
  const inspect = (evidenceId: string) =>
    void investigation.openTrail({
      investigationId,
      evidenceId,
      title: citationLabel(answer, evidenceId).replace(/^Inspect /u, ''),
    });
  const headline = headlineTarget(record, answer);
  // The summary states the earlier total, then the current one.
  const totals = answer.summary.evidenceIds.slice(0, 2).map((evidenceId) => ({
    investigationId,
    evidenceId,
    title: 'Where this total comes from',
    claim: answer.summary.text,
  }));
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
        {owned ? (
          <Share
            id={investigationId}
            shared={shared}
            onChange={investigation.share}
          />
        ) : (
          <p className="inline-status">
            Shared with you to read. To ask follow-up questions, investigate the
            month yourself.
          </p>
        )}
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
            <dd>
              {customerScope(answer.scope.permittedCustomerIds, customerNames)}
            </dd>
          </div>
        </dl>
        <h2 className="headline">
          <FigureText
            investigation={investigation}
            text={answer.answer.text.replace(/\.$/u, '')}
            targets={headline ? [headline] : []}
          />
        </h2>
        <p className="lede">
          <FigureText
            investigation={investigation}
            text={answer.summary.text}
            targets={totals}
          />
        </p>
        <PathOverview path={path} />
      </section>
      {answer.waterfall && (
        <Movement
          investigation={investigation}
          investigationId={investigationId}
          waterfall={answer.waterfall}
          change={headline}
        />
      )}
      <Losses
        investigation={investigation}
        investigationId={investigationId}
        drivers={answer.drivers}
        previousMonth={previousMonth}
      >
        <NextQuestions
          investigation={investigation}
          from="answer"
          questions={[
            // Reasons can only be looked for when some customers lost MRR.
            ...(answer.drivers.length > 0
              ? reasonQuestions(investigation, 'answer').slice(0, 1)
              : []),
            { text: countryStep.question, ask: compareCountries },
            { text: churnStep.question, ask: calculateChurn },
          ]}
        />
      </Losses>
      {path.length > 0 && (
        <ol className="path" aria-label="Follow-ups">
          {path.map((step) => {
            const props = { investigation, step };
            switch (step.kind) {
              case 'churn':
                return <Churn {...props} key={step.id} />;
              case 'country':
                return <Countries {...props} key={step.id} />;
              case 'customers':
                return <Customers {...props} key={step.id} />;
              case 'context':
                return (
                  <Context {...props} key={step.id} names={customerNames} />
                );
            }
          })}
        </ol>
      )}
      {answer.unknowns.length > 0 && (
        <section className="result-section unknowns">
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
      {answer.trend && (
        <Trend
          investigation={investigation}
          investigationId={investigationId}
          trend={answer.trend}
        />
      )}
      <PlanChart
        chart={answer.chart}
        investigation={investigation}
        investigationId={investigationId}
      />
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
      <Sources answer={answer} inspect={inspect} />
      <PlanTrail record={record} answer={answer} inspect={inspect} />
    </article>
  );
}
