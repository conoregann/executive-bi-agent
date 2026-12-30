import assert from 'node:assert/strict';
import test from 'node:test';
import {
  answers,
  checkAnswer,
  readQuestion,
  sets,
} from '../../../evals/questions/measure.mjs';

const questions = [...sets.tuning, ...sets.heldOut];

test('the question set is large, varied, and has no repeats', () => {
  assert.ok(questions.length >= 100);
  for (const set of Object.values(sets))
    assert.deepEqual([...new Set(set.map(({ kind }) => kind))].sort(), [
      'ambiguous',
      'hostile',
      'out_of_scope',
      'supported',
      'unsupported',
    ]);
  for (const key of ['id', 'question'])
    assert.equal(
      new Set(questions.map((item) => item[key].toLowerCase())).size,
      questions.length,
    );
  for (const { id, kind, answer, offers } of questions) {
    assert.equal(answer !== undefined, kind === 'supported', id);
    for (const name of [answer, offers])
      assert.ok(name === undefined || answers[name], id);
  }
});

test('every known answer has the figures calculated from the source rows', async () => {
  const checks = await Promise.all(Object.keys(answers).map(checkAnswer));
  assert.deepEqual(
    checks.filter(({ wrong }) => wrong.length > 0),
    [],
  );
});

test('no question is read as a different one', async () => {
  // How many are understood is measured by `pnpm eval:questions`. Only the IDs
  // appear here, so a failure does not reveal a held-out question.
  assert.deepEqual(
    (await Promise.all(questions.map((item) => readQuestion(item))))
      .filter(({ misread }) => misread)
      .map(({ id }) => id),
    [],
  );
});

/** A stand-in model that proposes one cause, citing its source for and against. */
const claims = (kind, source, contradictory = []) => ({
  complete: async (phase, input) =>
    phase === 'plan'
      ? { tools: input.approvedTools }
      : {
          hypotheses: [
            {
              kind,
              supportingEvidenceIds: [`ops_${source}`],
              contradictoryEvidenceIds: contradictory,
            },
          ],
        },
});
const judge = async (id, model) => (await checkAnswer(id, model)).explanation;

test('an explanation is judged by the causes shown', async () => {
  const pricing = claims('pricing', 'crm');
  const support = claims('support', 'support');
  const found = await judge('oct25-reasons', pricing);
  assert.equal(found.correct, true);
  assert.deepEqual(found.citations, { of: 1, count: 1 });
  assert.equal((await judge('selmara-jun25-support', support)).correct, true);
  // The wrong cause, or none, does not explain a loss that has a known cause.
  assert.equal((await judge('selmara-jun25-reasons', pricing)).correct, false);
  assert.equal((await judge('oct25-reasons')).correct, false);
  // The outage came after the customer had cancelled, so it is never shown.
  for (const id of [
    'mar26-reasons',
    'tornvik-mar26-reasons',
    'tornvik-mar26-support',
  ]) {
    const lured = await judge(id, support);
    assert.deepEqual([lured.correct, lured.shown], [true, []], id);
    assert.deepEqual(lured.proposed, ['support: after_cancellation'], id);
  }
});

test('a cause of the August decline comes with the evidence against it', async () => {
  for (const id of ['aug26-reasons', 'acme-aug26-reasons'])
    for (const contradictory of [[], ['ops_crm']]) {
      const { correct, shown } = await judge(
        id,
        claims('support', 'support', contradictory),
      );
      assert.deepEqual([correct, shown], [true, ['support']], id);
    }
  // This question reads no CRM records, so the budget freeze stays unseen.
  const unread = await judge('aug26-support', claims('support', 'support'));
  assert.deepEqual([unread.correct, unread.shown], [false, ['support']]);
});
