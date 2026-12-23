import type {
  InvestigationEvidence,
  OperationalRecord,
} from '@executive-bi/schemas';
import { CopyMarkdownButton } from './copy-markdown.tsx';
import { EvidenceButton } from './evidence.tsx';
import { countryName } from './format.ts';
import { MarkdownContent } from './markdown.tsx';
import { NextQuestions, Step, type NextQuestion } from './path.tsx';
import type { Investigation, PathStep } from './use-investigation.ts';

type UsageComparison = {
  customerId: string;
  previousActiveUsers: number | null;
  currentActiveUsers: number | null;
  activeUserChange: number | null;
};

const SOURCES: Record<string, string> = {
  crm: 'CRM',
  support: 'Support',
  usage: 'Usage',
};

/** Each question about reasons, and the exact one the API supports for it. */
const REASONS = [
  [
    'Why did these customers leave or pay less?',
    'Investigate revenue losses across sources',
  ],
  [
    'Did they contact support or use the product less?',
    'Did those accounts have support escalations or declining usage?',
  ],
  [
    'Did pricing play a part?',
    'What evidence supports a pricing-related explanation?',
  ],
] as const;

/** Questions about reasons. The first follows a list of losses; the rest, its answer. */
export function reasonQuestions(
  { findContext, customers }: Investigation,
  from: 'answer' | 'customers',
): NextQuestion[] {
  const { country } = customers.answer?.contributions ?? {};
  // The same question can be open for all losses and for one country.
  const where =
    from === 'customers' && country !== undefined
      ? ` in ${countryName(country)}`
      : '';
  return REASONS.map(([question, sources]) => {
    const text = question.replace('these customers', `these customers${where}`);
    return { text, ask: () => findContext(from, text, sources) };
  });
}

export function Context({
  investigation,
  step,
  names,
}: {
  investigation: Investigation;
  step: PathStep;
  /** Customer names by ID, where the evidence has them. */
  names: ReadonlyMap<string, string>;
}) {
  const { context } = investigation;
  const { answer } = context;
  const inspect = (evidenceId: string, title = 'Evidence') =>
    void investigation.openTrail({
      investigationId: answer!.record.investigationId,
      evidenceId,
      title,
    });
  const from = step.from === 'customers' ? 'customers' : 'answer';
  return (
    <Step
      step={step}
      state={context}
      finding={
        answer &&
        (answer.record.hypotheses.length > 0
          ? 'The records suggest possible reasons'
          : 'The records do not confirm a reason')
      }
    >
      {answer && (
        <div className="cross-results">
          <p className="meta-line">
            Customers:{' '}
            {answer.record.customerIds
              .map((id) => names.get(id) ?? id)
              .join(', ') || 'None'}
          </p>
          <div className="cross-source">
            <h3>Tentative hypotheses</h3>
            {answer.record.hypotheses.length === 0 && (
              <p>
                No validated model explanation is available. Review the observed
                records and document excerpts.
              </p>
            )}
            {answer.record.hypotheses.map((hypothesis, index) => (
              <div key={index}>
                <p>
                  {hypothesis.kind} may be relevant to the retained losses;
                  causality is unconfirmed.
                </p>
                <p>Supporting references:</p>
                {hypothesis.supportingEvidenceIds.map((id) => (
                  <EvidenceButton key={id} onClick={() => inspect(id)}>
                    {id}
                  </EvidenceButton>
                ))}
                <p>Contradictory references:</p>
                {hypothesis.contradictoryEvidenceIds.map((id) => (
                  <EvidenceButton key={id} onClick={() => inspect(id)}>
                    {id}
                  </EvidenceButton>
                ))}
              </div>
            ))}
          </div>
          <details className="supporting-details">
            <summary>How context was investigated</summary>
            <p className="meta-line">
              Approved plan: {answer.record.plan.steps.join(' → ')} · Plan
              source: {answer.record.plan.planner} · Hypothesis review:{' '}
              {answer.record.modelStatus}
            </p>
            <p className="ai-explanation">
              {answer.record.plan.planner === 'model' ||
              answer.record.modelStatus !== 'disabled'
                ? 'AI may select among approved context sources and propose tentative explanations. The app checks each proposal against cited evidence; MRR values and customer scope come from validated data.'
                : 'No AI model was used for this context follow-up. The app queried the approved sources; MRR values and customer scope come from validated data.'}
            </p>
          </details>
          {answer.evidence
            .filter((item) => item.source === 'synthetic_operational_records')
            .map((item) => (
              <OperationalRecords
                key={item.evidenceId}
                item={item}
                names={names}
                onInspect={() =>
                  inspect(
                    item.evidenceId,
                    `${String(item.scope.source)} records`,
                  )
                }
              />
            ))}
          {answer.evidence
            .filter((item) => item.type === 'document_chunk')
            .map((item) => (
              <div className="cross-source" key={item.evidenceId}>
                <h3>Document context</h3>
                <div className="cross-document-excerpt">
                  <MarkdownContent
                    text={(item.content.excerpt as string | undefined) ?? ''}
                  />
                  <CopyMarkdownButton
                    text={(item.content.excerpt as string | undefined) ?? ''}
                  />
                </div>
                <EvidenceButton
                  onClick={() => inspect(item.evidenceId, 'Document')}
                >
                  Inspect document {item.sourceRef}
                </EvidenceButton>
              </div>
            ))}
          <div className="cross-source">
            <h3>Coverage and limitations</h3>
            <ul>
              {answer.record.warnings.map((text, index) => (
                <li key={index}>{text}</li>
              ))}
            </ul>
            <details className="supporting-details nested-details">
              <summary>Retained revenue evidence</summary>
              <div className="source-actions">
                {answer.parentEvidence.map((item) => (
                  <EvidenceButton
                    key={item.evidenceId}
                    onClick={() =>
                      void investigation.openTrail({
                        investigationId: answer.record.parentInvestigationId,
                        evidenceId: item.evidenceId,
                        title: 'Revenue evidence',
                      })
                    }
                  >
                    Inspect parent evidence {item.evidenceId}
                  </EvidenceButton>
                ))}
              </div>
            </details>
          </div>
          <NextQuestions
            investigation={investigation}
            from={from}
            questions={reasonQuestions(investigation, from)}
          />
        </div>
      )}
    </Step>
  );
}

function OperationalRecords({
  item,
  names,
  onInspect,
}: {
  item: InvestigationEvidence;
  names: ReadonlyMap<string, string>;
  onInspect: () => void;
}) {
  return (
    <details className="supporting-details cross-source">
      <summary>
        {SOURCES[String(item.scope.source)] ?? String(item.scope.source)}{' '}
        records
      </summary>
      <p className="meta-line">
        Source status: {String(item.scope.sourceStatus)} · Freshness:{' '}
        {item.freshness} · Missing coverage:{' '}
        {Array.isArray(item.content.missingCustomerIds)
          ? item.content.missingCustomerIds.join(', ') || 'None'
          : 'Unavailable'}{' '}
        · Stale coverage:{' '}
        {Array.isArray(item.content.staleCustomerIds)
          ? item.content.staleCustomerIds.join(', ') || 'None'
          : 'Unavailable'}
      </p>
      <p className="meta-line">
        Confirmed no events:{' '}
        {Array.isArray(item.content.confirmedAbsentCustomerIds)
          ? item.content.confirmedAbsentCustomerIds.join(', ') || 'None'
          : 'Unavailable'}
      </p>
      <div
        className="table-scroll"
        tabIndex={0}
        role="region"
        aria-label={`${String(item.scope.source)} records`}
      >
        <table>
          <caption>Observed operational records</caption>
          <thead>
            <tr>
              <th scope="col">Customer</th>
              <th scope="col">Month</th>
              <th scope="col">Category</th>
              <th scope="col">Active users</th>
              <th scope="col">Source excerpt</th>
            </tr>
          </thead>
          <tbody>
            {Array.isArray(item.content.rows) &&
              (item.content.rows as OperationalRecord[]).map((row) => (
                <tr key={row.recordId}>
                  <td>{names.get(row.customerId) ?? row.customerId}</td>
                  <td>{row.month}</td>
                  <td>{row.category}</td>
                  <td>{row.activeUsers ?? 'Not applicable'}</td>
                  <td>{row.note}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {Array.isArray(item.content.usageComparisons) && (
        <ul>
          {(item.content.usageComparisons as UsageComparison[]).map((row) => (
            <li key={row.customerId}>
              {names.get(row.customerId) ?? row.customerId}: active users{' '}
              {row.previousActiveUsers ?? 'Missing'} →{' '}
              {row.currentActiveUsers ?? 'Missing'}, change{' '}
              {row.activeUserChange ?? 'Unavailable'}.
            </li>
          ))}
        </ul>
      )}
      <EvidenceButton onClick={onInspect}>
        Inspect {String(item.scope.source)} query evidence
      </EvidenceButton>
    </details>
  );
}
