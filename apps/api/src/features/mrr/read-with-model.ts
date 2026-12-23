import type { InvestigationModel } from '@executive-bi/ai';
import { bounded } from '@executive-bi/investigations';
import { modelReadingSchema } from '@executive-bi/schemas';
import { reportStepFailure } from '../../log.js';
import { readQuestion } from './resolve-question.js';

/** Someone is waiting to check the reading, so a slow model is not worth it. */
const READING_MS = 8_000;

/**
 * Reads a question with the fixed rules, and asks the model only about words they
 * do not know. The model chooses a topic. The rules still read the month and the
 * customers, and refuse the rest, so a failed or poor reply changes nothing.
 */
export async function resolveQuestionWithModel(
  question: string,
  options: Parameters<typeof readQuestion>[1],
  model: InvestigationModel | undefined,
  now = new Date(),
) {
  const { resolution, forModel } = readQuestion(question, options, now);
  if (!model || forModel === undefined) return resolution;
  try {
    const { topic, coversEverything } = modelReadingSchema.parse(
      await bounded(
        (signal) => model.complete('question', { question: forModel }, signal),
        Date.now() + READING_MS,
      ),
    );
    return topic === 'none' || !coversEverything
      ? resolution
      : readQuestion(question, options, now, topic).resolution;
  } catch (error) {
    reportStepFailure('model_question', error);
    return resolution;
  }
}
