// Prints one table of every saved model run beside the application without a model.
// Runs of other rules, prompts, or questions are left out, because they would
// measure something else. Makes no model calls.
import { readdir, readFile } from 'node:fs/promises';

import { createReport, version } from './report.mjs';

const folder = new URL('runs/', import.meta.url);
const files = await readdir(folder).catch(() => []);
const saved = await Promise.all(
  files
    .filter((name) => name.endsWith('.json'))
    .map(async (name) =>
      JSON.parse(await readFile(new URL(name, folder), 'utf8')),
    ),
);
const current = saved.filter((run) => run.version === version);
const columns = new Map([['No model', [await createReport()]]]);
for (const run of current) {
  const { name } = run.model;
  columns.set(name, [...(columns.get(name) ?? []), run]);
}

const seconds = (ms) => ms / 1000;
/** Spread over every question and explanation, including those the rules answered. */
function perAnswer({ heldOut, tuning, explanations, model }, read) {
  if (!model || !heldOut.complete || !tuning.complete || !explanations.complete)
    return undefined;
  const questions = [heldOut, tuning].flatMap((set) => [
    set.supportedReadCorrectly.of,
    set.othersDeclinedOrClarified.of,
  ]);
  const answers = questions.reduce(
    (sum, count) => sum + count,
    explanations.cases.length,
  );
  return read(model.spend) / answers;
}
/** Each measure reads a value from one run, or nothing if it was cut short. */
const measures = [
  ['Runs', (run) => run, (values) => String(values.length)],
  [
    'Supported questions read correctly, held out',
    ({ heldOut }) => heldOut.supportedReadCorrectly?.percent,
    '%',
  ],
  [
    'Other questions declined or clarified, held out',
    ({ heldOut }) => heldOut.othersDeclinedOrClarified?.percent,
    '%',
  ],
  ['Questions misread, held out', ({ heldOut }) => heldOut.misread, ''],
  [
    'Supported questions read correctly, tuning',
    ({ tuning }) => tuning.supportedReadCorrectly?.percent,
    '%',
  ],
  ['Questions misread, tuning', ({ tuning }) => tuning.misread, ''],
  [
    'Correct causes found',
    ({ explanations }) => explanations.causesFound?.percent,
    '%',
  ],
  [
    'Wrong causes avoided',
    ({ explanations }) => explanations.wrongCausesAvoided?.percent,
    '%',
  ],
  [
    'Explanations the model completed',
    ({ explanations, model }) => model && explanations.modelReplied?.percent,
    '%',
  ],
  [
    'Citations that support the cause',
    ({ explanations }) => explanations.citationsThatSupport?.percent,
    '%',
  ],
  [
    'Expected sources found',
    ({ explanations, knownAnswers }) =>
      explanations.complete ? knownAnswers.sourcesFound.percent : undefined,
    '%',
  ],
  ['Failed calls', ({ model }) => model?.failedCalls, ''],
  ['Provider outages, asked again', ({ model }) => model?.outages, ''],
  [
    'Reading time, 95% within',
    ({ heldOut, model }) =>
      model && heldOut.complete ? seconds(model.readingTime.p95Ms) : undefined,
    ' s',
  ],
  [
    'Explanation time, 95% within',
    ({ explanations, model }) =>
      model && explanations.complete
        ? seconds(explanations.time.p95Ms)
        : undefined,
    ' s',
  ],
  [
    'Tokens per answer',
    (run) =>
      perAnswer(
        run,
        ({ inputTokens, outputTokens }) => inputTokens + outputTokens,
      ),
    '',
  ],
  [
    'Cost per answer, USD',
    (run) => perAnswer(run, ({ costUsd }) => costUsd),
    '',
  ],
];
const round = (value) =>
  Number(value < 1 ? value.toPrecision(3) : value.toFixed(1));
/** The mean, and the lowest and highest where runs differ. */
function summarize(values, unit) {
  if (values.length === 0) return '—';
  const low = Math.min(...values);
  const high = Math.max(...values);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return low === high
    ? `${round(mean)}${unit}`
    : `${round(mean)}${unit} (${round(low)}–${round(high)})`;
}

const row = (cells) => `| ${cells.join(' | ')} |`;
console.log(row(['Measure', ...columns.keys()]));
console.log(row(['---', ...[...columns.keys()].map(() => '---')]));
for (const [name, read, unit] of measures)
  console.log(
    row([
      name,
      ...[...columns.values()].map((runs) => {
        const values = runs
          .map(read)
          .filter((value) => value !== undefined && value !== null);
        return typeof unit === 'function'
          ? unit(values)
          : summarize(values, unit);
      }),
    ]),
  );
console.log(
  `\nVersion ${version}, seed ${columns.get('No model')[0].seed}. ${saved.length - current.length} saved runs of other versions left out.`,
);
for (const run of current)
  console.log(
    `- ${run.date.slice(0, 16)} ${run.model.name}: reported as ${run.model.reportedVersions.join(', ') || 'nothing'}, ${run.model.spend.calls} calls, ${run.model.spend.inputTokens} tokens in, ${run.model.spend.outputTokens} out${run.model.stopped ? `, stopped by ${run.model.stopped}` : ''}`,
  );
