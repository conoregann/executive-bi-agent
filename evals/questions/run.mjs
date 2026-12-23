// Measures how questions are read, and whether the answers they lead to have the
// known figures and sources. Uses no model. Failures are listed for the tuning
// questions only: seeing the held-out ones would be the start of tuning on them.
import { answers, checkAnswer, readQuestion, sets } from './measure.mjs';

const checks = await Promise.all(Object.keys(answers).map(checkAnswer));
const share = (items, test) => {
  const count = items.filter(test).length;
  return {
    count,
    of: items.length,
    percent: items.length
      ? Math.round((count / items.length) * 1000) / 10
      : null,
  };
};
const measure = (questions) => {
  const results = questions.map(readQuestion);
  const supported = results.filter(({ kind }) => kind === 'supported');
  const others = results.filter(({ kind }) => kind !== 'supported');
  return {
    supportedReadCorrectly: share(supported, ({ correct }) => correct),
    othersDeclinedOrClarified: share(others, ({ correct }) => correct),
    byKind: Object.fromEntries(
      [...new Set(others.map(({ kind }) => kind))].map((kind) => [
        kind,
        share(
          others.filter((item) => item.kind === kind),
          ({ correct }) => correct,
        ),
      ]),
    ),
    bestAlternativeOffered: share(
      others.filter(({ offered }) => offered !== undefined),
      ({ offered }) => offered,
    ),
    misread: results.filter(({ misread }) => misread).length,
  };
};
const tuning = sets.tuning.map(readQuestion);
const sources = Object.values(answers).flatMap((answer) => answer.sources);
const missing = checks.flatMap((item) => item.missing);
console.log(
  JSON.stringify(
    {
      label: 'synthetic',
      reader: 'fixed rules',
      heldOut: measure(sets.heldOut),
      tuning: measure(sets.tuning),
      knownAnswers: {
        figuresCorrect: share(checks, ({ wrong }) => wrong.length === 0),
        sourcesFound: {
          count: sources.length - missing.length,
          of: sources.length,
          percent:
            Math.round((1 - missing.length / sources.length) * 1000) / 10,
        },
        problems: checks.filter(
          (item) => item.wrong.length + item.missing.length > 0,
        ),
      },
      tuningFailures: tuning
        .filter(({ correct, offered }) => !correct || offered === false)
        .map(({ id, question, correct, reading }) => ({
          id,
          question,
          problem: correct ? 'best alternative not offered' : 'misjudged',
          reading: reading.message ?? {
            month: reading.month,
            customerIds: reading.customerIds,
            followUp: reading.followUp?.question ?? reading.followUp?.kind,
          },
        })),
    },
    null,
    2,
  ),
);
if (checks.some(({ wrong }) => wrong.length > 0)) process.exitCode = 1;
