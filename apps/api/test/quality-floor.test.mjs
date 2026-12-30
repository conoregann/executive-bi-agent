import assert from 'node:assert/strict';
import test from 'node:test';
import { createReport } from '../../../evals/questions/report.mjs';

// The scores of the fixed rules without a model. Raise a floor when a score rises,
// and never lower one without recording why in docs/results.md. Only totals appear
// here, so a failure does not reveal a held-out question.
const FLOORS = {
  'supported questions read, held out': 14,
  'supported questions read, tuning': 41,
  'other questions declined, held out': 26,
  'other questions declined, tuning': 53,
  'known figures correct': 35,
  'expected sources found': 50,
};

test('answer quality without a model does not fall', async () => {
  const { heldOut, tuning, knownAnswers } = await createReport();
  const scores = {
    'supported questions read, held out': heldOut.supportedReadCorrectly,
    'supported questions read, tuning': tuning.supportedReadCorrectly,
    'other questions declined, held out': heldOut.othersDeclinedOrClarified,
    'other questions declined, tuning': tuning.othersDeclinedOrClarified,
    'known figures correct': knownAnswers.figuresCorrect,
    'expected sources found': knownAnswers.sourcesFound,
  };
  assert.deepEqual(
    Object.entries(scores)
      .filter(([name, { count }]) => count < FLOORS[name])
      .map(([name, { count }]) => `${name}: ${count}, was ${FLOORS[name]}`),
    [],
  );
});
