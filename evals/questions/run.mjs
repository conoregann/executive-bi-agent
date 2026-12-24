// Measures how questions are read, and whether the answers they lead to have the
// known figures, sources, and explanations. Uses no model unless `--provider` names
// one. A run with a model is saved, so that `pnpm eval:models` can compare runs.
import { mkdir, writeFile } from 'node:fs/promises';

import { connect } from '../live-model.mjs';
import { createReport } from './report.mjs';

const live = process.argv.includes('--provider')
  ? connect('eval:questions', { defaultRepeats: '1' })
  : undefined;
if (live && live.repeats !== 1)
  throw new Error('Run the command again to repeat it.');

const report = await createReport(live);
const text = `${JSON.stringify(report, null, 2)}\n`;
console.log(text);
if (report.model?.spend.calls) {
  const folder = new URL('runs/', import.meta.url);
  const name = `${live.values.model}-${report.date}`.replace(/[^\w.-]/gu, '-');
  await mkdir(folder, { recursive: true });
  await writeFile(new URL(`${name}.json`, folder), text);
  console.log(`Saved evals/questions/runs/${name}.json`);
}
const { figuresCorrect } = report.knownAnswers;
if (live?.meter.stopped || figuresCorrect.count < figuresCorrect.of)
  process.exitCode = 1;
