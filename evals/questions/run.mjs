// Measures how questions are read, and whether the answers they lead to have the
// known figures and sources. Uses no model unless `--provider` names one, and then
// asks it only about questions the fixed rules cannot read. Failures are listed for the tuning
// questions only: seeing the held-out ones would be the start of tuning on them.
import { setTimeout as delay } from 'node:timers/promises';

import { connect } from '../live-model.mjs';
import { answers, checkAnswer, readQuestion, sets } from './measure.mjs';

const live = process.argv.includes('--provider')
  ? connect('eval:questions', { defaultRepeats: '1' })
  : undefined;
if (live && live.repeats !== 1)
  throw new Error('Run the command again to repeat it.');
// A free tier allows few calls a minute.
const pauseMs = live?.values.free ? 5_000 : 0;

/** Reads one after another, and stops when the provider allows no more calls. */
async function readAll(questions) {
  const results = [];
  for (const question of questions) {
    const before = live?.meter.totals.calls;
    const result = await readQuestion(question, live?.model);
    const asked = live && live.meter.totals.calls > before;
    const call = asked ? live.meter.calls.at(-1) : undefined;
    results.push({ ...result, modelReply: call?.error ?? call?.proposal });
    if (live?.meter.stopped) return { results, complete: false };
    if (asked) await delay(pauseMs);
  }
  return { results, complete: true };
}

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
const measure = ({ results, complete }) => {
  // Part of a set says nothing about the whole.
  if (!complete) return { complete, measured: results.length };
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
    readByModel: results.filter(({ reading }) => reading.readBy === 'model')
      .length,
  };
};
// Held out first: it is the measure, and a free tier may stop the rest.
const heldOut = await readAll(sets.heldOut);
const tuning = await readAll(sets.tuning);
const times = (live?.meter.calls ?? [])
  .map(({ ms }) => ms)
  .sort((left, right) => left - right);
const percentile = (value) =>
  Math.round(times[Math.ceil(times.length * value) - 1] ?? 0);
const sources = Object.values(answers).flatMap((answer) => answer.sources);
const missing = checks.flatMap((item) => item.missing);
console.log(
  JSON.stringify(
    {
      label: 'synthetic',
      date: new Date().toISOString().slice(0, 10),
      reader: live ? 'fixed rules, then a model' : 'fixed rules',
      ...(live
        ? {
            model: {
              provider: live.values.provider,
              name: live.values.model,
              reportedVersions: [...live.meter.versions],
              failedCalls: live.meter.calls.filter(({ error }) => error).length,
              time: { p50Ms: percentile(0.5), p95Ms: percentile(0.95) },
              spend: live.meter.totals,
              ...(live.meter.stopped
                ? { stopped: live.meter.stopped, refusal: live.meter.refusal }
                : {}),
            },
          }
        : {}),
      heldOut: measure(heldOut),
      tuning: measure(tuning),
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
      tuningFailures: tuning.results
        .filter(({ correct, offered }) => !correct || offered === false)
        .map(({ id, question, correct, reading, modelReply }) => ({
          id,
          question,
          problem: correct ? 'best alternative not offered' : 'misjudged',
          reading: reading.message ?? {
            month: reading.month,
            customerIds: reading.customerIds,
            followUp: reading.followUp?.question ?? reading.followUp?.kind,
          },
          // Absent when the model was not asked.
          modelReply,
        })),
    },
    null,
    2,
  ),
);
if (live?.meter.stopped || checks.some(({ wrong }) => wrong.length > 0))
  process.exitCode = 1;
