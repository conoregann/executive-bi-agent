import type { CrossSourceAnswer } from '@executive-bi/schemas';

type Review = NonNullable<CrossSourceAnswer['record']['modelReview']>;
type Hypothesis = NonNullable<Review['synthesis']>['hypotheses'][number];

const SOURCES: Record<string, string> = {
  crm: 'CRM',
  support: 'support',
  usage: 'usage',
};
const REASONS: Record<Hypothesis['kind'], string> = {
  pricing: 'Pricing played a part',
  support: 'Support problems played a part',
  usage: 'Falling usage played a part',
};
const REJECTIONS = {
  no_reply:
    'The model gave no usable reply in time, or its daily limit was used up.',
  malformed: 'The reply did not follow the required format, so it is not kept.',
  not_approved: 'It included a source not approved for this question.',
  evidence_unavailable:
    'It cited evidence that this investigation does not have.',
  evidence_unreliable: 'It cited evidence that is out of date or incomplete.',
  facts_do_not_match: 'No matching record supports it.',
  after_cancellation:
    'The only matching records are dated after the customer cancelled.',
} as const;

const list = new Intl.ListFormat('en');
/** `CRM records` for `ops_crm`; any other evidence keeps its ID. */
const cited = (ids: readonly string[]) =>
  list.format(
    ids.map((id) => {
      const source = SOURCES[id.replace(/^ops_/u, '')];
      return id.startsWith('ops_') && source ? `${source} records` : id;
    }),
  );

/** Each thing the model proposed, and what the application decided about it. */
export function ModelReview({ review }: { review: Review }) {
  const { plan, synthesis } = review;
  return (
    <div className="cross-source model-review">
      <h3>What the AI model proposed</h3>
      <p>
        The app checks every proposal. The model cannot set a number, a
        customer, or a month. Records that report another reason are added to
        the evidence against each reason shown.
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Proposal</th>
            <th scope="col">Decision</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              {plan.proposed
                ? `Read ${list.format(plan.proposed.map((source) => SOURCES[source] ?? source))} records`
                : 'Which sources to read'}
            </td>
            <Decision rejection={plan.rejection} />
          </tr>
          {synthesis?.hypotheses.map((hypothesis, index) => (
            <tr key={index}>
              <td>
                {REASONS[hypothesis.kind]}
                <small>
                  Based on {cited(hypothesis.supportingEvidenceIds)}
                  {hypothesis.contradictoryEvidenceIds.length > 0 &&
                    `; against it, ${cited(hypothesis.contradictoryEvidenceIds)}`}
                </small>
              </td>
              <Decision
                rejection={hypothesis.rejection}
                accepted="Accepted as possible, not proven"
              />
            </tr>
          ))}
          {synthesis?.hypotheses.length === 0 && (
            <tr>
              <td>
                {synthesis.rejection
                  ? 'Possible reasons'
                  : 'No possible reasons'}
              </td>
              <Decision
                rejection={synthesis.rejection}
                accepted="Nothing to check"
              />
            </tr>
          )}
        </tbody>
      </table>
      {!synthesis && (
        <p>
          The model was not asked for reasons, because its first reply failed.
        </p>
      )}
    </div>
  );
}

function Decision({
  rejection,
  accepted = 'Accepted',
}: {
  rejection: keyof typeof REJECTIONS | undefined;
  accepted?: string;
}) {
  return (
    <td>
      {rejection ? (
        <>
          <strong>Rejected</strong>
          <small>{REJECTIONS[rejection]}</small>
        </>
      ) : (
        <strong>{accepted}</strong>
      )}
    </td>
  );
}
