// Reads both question sets, runs the known answers, and reports the totals. Uses a
// model only when one is connected. Failures are listed for the tuning questions
// only: seeing the held-out ones would be the start of tuning on them.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

import { SEED } from '../../data/synthetic/generate-company.mjs';
import { answers, checkAnswer, readQuestion, sets } from './measure.mjs';

/** Changes when anything that decides a result does, so unlike runs never mix. */
export const version = createHash('sha256')
  .update(
    (
      await Promise.all(
        [
          '../../apps/api/src/features/mrr/read-with-model.ts',
          '../../apps/api/src/features/mrr/resolve-question.ts',
          '../../data/synthetic/generate-company.mjs',
          '../../data/synthetic/stories.mjs',
          '../../packages/ai/src/index.ts',
          '../../packages/investigations/src/cross-source.ts',
          '../investigations/company-stories.json',
          '../live-model.mjs',
          'answers.json',
          'held-out.json',
          'measure.mjs',
          'report.mjs',
          'tuning.json',
        ].map((name) => readFile(new URL(name, import.meta.url), 'utf8')),
      )
    ).join('\0'),
  )
  .digest('hex')
  .slice(0, 8);

/** Waits before asking a busy provider again. After the last, the run stops. */
const RETRY_MS = [15_000, 30_000, 60_000];
/** The provider's fault, which says nothing about the model. */
const isOutage = ({ error }) => /^http_5/u.test(error);

const share = (items, test) => {
  const count = items.filter(test).length;
  return ratio(count, items.length);
};
const ratio = (count, of) => ({
  count,
  of,
  percent: of ? Math.round((count / of) * 1000) / 10 : null,
});
const percentiles = (values) => {
  const sorted = [...values].sort((left, right) => left - right);
  const at = (part) =>
    Math.round(sorted[Math.ceil(sorted.length * part) - 1] ?? 0);
  return { p50Ms: at(0.5), p95Ms: at(0.95) };
};

function measureQuestions({ results, complete }) {
  // Part of a set says nothing about the whole.
  if (!complete) return { complete, measured: results.length };
  const supported = results.filter(({ kind }) => kind === 'supported');
  const others = results.filter(({ kind }) => kind !== 'supported');
  return {
    complete,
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
}

function measureExplanations({ results, complete }) {
  if (!complete) return { complete, measured: results.length };
  const explained = results.map(({ explanation }) => explanation);
  const named = ({ expected }) => ['pricing', 'support'].includes(expected);
  const cited = explained.map(({ citations }) => citations);
  const total = (key) => cited.reduce((sum, item) => sum + item[key], 0);
  return {
    complete,
    causesFound: share(explained.filter(named), ({ correct }) => correct),
    wrongCausesAvoided: share(
      explained.filter((item) => !named(item)),
      ({ correct }) => correct,
    ),
    modelReplied: share(explained, ({ modelReplied }) => modelReplied),
    citationsThatSupport: ratio(total('count'), total('of')),
    time: percentiles(explained.map(({ elapsedMs }) => elapsedMs)),
    cases: results.map(({ id, explanation }) => ({ id, ...explanation })),
  };
}

/** `live` comes from `connect`. Without it, only the fixed rules are measured. */
export async function createReport(live) {
  /** Runs one after another, and stops when the provider allows no more calls. */
  async function each(items, run, pauseMs) {
    const results = [];
    for (const item of items) {
      if (live?.meter.stopped) return { results, complete: false };
      const before = live?.meter.totals.calls;
      let result;
      for (let attempt = 0; ; attempt += 1) {
        const start = live?.meter.calls.length;
        result = await run(item);
        if (!live?.meter.calls.slice(start).some(isOutage)) break;
        if (attempt === RETRY_MS.length) {
          live.meter.stopped ??= 'provider outage';
          break;
        }
        await delay(RETRY_MS[attempt]);
      }
      const asked = live && live.meter.totals.calls > before;
      // The item was cut short, so it says nothing about the model.
      if (live?.meter.stopped) return { results, complete: false };
      const call = asked ? live.meter.calls.at(-1) : undefined;
      results.push({ ...result, modelReply: call?.error ?? call?.proposal });
      // A free tier allows few calls a minute, and an explanation makes two.
      if (asked && live.values.free) await delay(pauseMs);
    }
    return { results, complete: true };
  }
  const read = (questions) =>
    each(questions, (item) => readQuestion(item, live?.model), 5_000);

  const ids = Object.keys(answers);
  const checks = await Promise.all(ids.map((id) => checkAnswer(id)));
  // Held out first: it is the measure, and a free tier may stop the rest.
  const heldOut = await read(sets.heldOut);
  const explanations = await each(
    ids.filter((id) => answers[id].explanation),
    (id) => checkAnswer(id, live?.model),
    10_000,
  );
  const tuning = await read(sets.tuning);

  // A model may read fewer sources, so its own answers replace the others.
  const withModel = new Map(
    explanations.results.map((item) => [item.id, item]),
  );
  const known = checks.map((item) => withModel.get(item.id) ?? item);
  const missing = known.flatMap((item) => item.missing).length;
  const sources = Object.values(answers).flatMap((item) => item.sources).length;
  const calls = live?.meter.calls ?? [];
  const answered = calls.filter((call) => !isOutage(call));
  const readings = answered.filter(({ phase }) => phase === 'question');
  return {
    label: 'synthetic',
    date: new Date().toISOString(),
    seed: SEED,
    version,
    reader: live ? 'fixed rules, then a model' : 'fixed rules',
    ...(live
      ? {
          model: {
            provider: live.values.provider,
            name: live.values.model,
            reportedVersions: [...live.meter.versions],
            failedCalls: answered.filter(({ error }) => error).length,
            outages: calls.length - answered.length,
            readingTime: percentiles(readings.map(({ ms }) => ms)),
            spend: live.meter.totals,
            ...(live.meter.stopped
              ? { stopped: live.meter.stopped, refusal: live.meter.refusal }
              : {}),
          },
        }
      : {}),
    heldOut: measureQuestions(heldOut),
    explanations: measureExplanations(explanations),
    tuning: measureQuestions(tuning),
    knownAnswers: {
      figuresCorrect: share(known, ({ wrong }) => wrong.length === 0),
      sourcesFound: ratio(sources - missing, sources),
      problems: known
        .filter((item) => item.wrong.length + item.missing.length > 0)
        .map(({ id, wrong, missing: notFound }) => ({
          id,
          wrong,
          missing: notFound,
        })),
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
  };
}
