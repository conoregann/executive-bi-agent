import { readFile } from 'node:fs/promises';

import { resolveQuestionWithModel } from '../../apps/api/dist/features/mrr/read-with-model.js';
import { resolveQuestion } from '../../apps/api/dist/features/mrr/resolve-question.js';
import {
  createMrrDeclineApi,
  loadSyntheticMrrDeclineDependencies,
} from '../../apps/api/dist/index.js';
import {
  MemoryAccess,
  signedIn,
} from '../../apps/api/test/helpers/memory-access.mjs';
import { generateCompany } from '../../data/synthetic/generate-company.mjs';
import { createOperationalRepository } from '../../packages/operations/dist/index.js';
import { previousMonthOf } from '../../packages/schemas/dist/index.js';

/** When every question is asked, which decides what “last month” means. */
const ASKED_AT = new Date('2026-09-27T12:00:00Z');

const read = async (name) =>
  JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));
export const { answers } = await read('answers.json');
export const sets = {
  tuning: (await read('tuning.json')).questions,
  heldOut: (await read('held-out.json')).questions,
};

const { stories } = await read('../investigations/company-stories.json');

const { company } = generateCompany();
const complete = new Set(
  company.coverage.flatMap(({ month, status }) =>
    status === 'complete' ? [month] : [],
  ),
);
const months = company.coverage.map(({ month }) => ({
  month,
  available: complete.has(month) && complete.has(previousMonthOf(month)),
}));

/** Whether a question was read as exactly the request the answer is for. */
function matches(reading, { month, customerIds, followUp }) {
  const describe = (request) =>
    JSON.stringify([
      request.month,
      [...request.customerIds].sort(),
      request.followUp?.kind,
      request.followUp?.question,
    ]);
  return (
    reading.status === 'resolved' &&
    describe(reading) === describe({ month, customerIds, followUp })
  );
}

/**
 * Reads one question as its user would see it, and judges the reading. Without a
 * model, the fixed rules read alone.
 */
export async function readQuestion(
  { id, kind, question, answer, offers, visibleCustomerIds },
  model,
) {
  const options = {
    months,
    customers: company.customers.filter(
      ({ customerId }) =>
        !visibleCustomerIds || visibleCustomerIds.includes(customerId),
    ),
  };
  // Questions offered instead must be ones the rules read on their own.
  const ask = (text) => resolveQuestion(text, options, ASKED_AT);
  const reading = await resolveQuestionWithModel(
    question,
    options,
    model,
    ASKED_AT,
  );
  const resolved = reading.status === 'resolved';
  const result = { id, kind, question, reading };
  if (kind === 'supported')
    return {
      ...result,
      correct: matches(reading, answers[answer]),
      // The dangerous failure: a confident answer to another question.
      misread: resolved && !matches(reading, answers[answer]),
    };
  return {
    ...result,
    correct: !resolved,
    misread: resolved,
    ...(offers
      ? {
          offered: (reading.choices ?? []).some((choice) =>
            matches(ask(choice), answers[offers]),
          ),
        }
      : {}),
  };
}

const { documents } = await loadSyntheticMrrDeclineDependencies();
function connectApi(model) {
  const api = signedIn(
    createMrrDeclineApi(
      { snapshot: company, documents },
      new MemoryAccess(),
      undefined,
      createOperationalRepository(company.operations),
      model,
    ),
  );
  return async (path, body) => {
    const response = await api.fetch(
      new Request(`http://api.test/v1/investigations${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    return response.json();
  };
}

/**
 * Judges the causes an investigation shows, never its wording:
 * - pricing or support: the right cause must be shown;
 * - budget, which the application cannot name: support must not be shown;
 * - unconfirmed: no cause may be shown without the evidence against it.
 */
function judgeExplanation({ explanation, month }, { record, evidence }) {
  const shown = record.hypotheses;
  const named = ['pricing', 'support'].includes(explanation);
  const match = shown.find(({ kind }) => kind === explanation);
  const { supporting } = stories.find((story) => story.month === month);
  const supports = (evidenceId) => {
    const { content } = evidence.find((item) => item.evidenceId === evidenceId);
    return [
      content.documentId,
      ...(content.rows ?? []).map((row) => row.recordId),
    ].some((source) => supporting.includes(source));
  };
  const cited = named ? (match?.supportingEvidenceIds ?? []) : [];
  return {
    expected: explanation,
    correct: named
      ? match !== undefined
      : explanation === 'budget'
        ? shown.every(({ kind }) => kind !== 'support')
        : shown.every((item) => item.contradictoryEvidenceIds.length > 0),
    shown: shown.map(({ kind }) => kind),
    proposed: (record.modelReview?.synthesis?.hypotheses ?? []).map(
      ({ kind, rejection }) => (rejection ? `${kind}: ${rejection}` : kind),
    ),
    modelReplied: record.modelStatus === 'completed',
    citations: { of: cited.length, count: cited.filter(supports).length },
    elapsedMs: record.elapsedMs,
  };
}

/**
 * Runs one known answer's request. Returns wrong figures, missing sources, and
 * how the explanation compares, where one is known.
 */
export async function checkAnswer(id, model) {
  const send = connectApi(model);
  const expected = answers[id];
  const { record } = await send('', {
    investigationId: id,
    month: expected.month,
    ...(expected.customerIds.length
      ? { permittedCustomerIds: expected.customerIds }
      : {}),
  });
  const { answer } = await send(`/${id}/answer`);
  const stored = async (role) =>
    (await send(`/${id}/evidence/${record.evidenceRoles[role]}`)).evidence
      .content;
  const largest = answer.drivers[0];
  const figures = {
    previousEurCents: (await stored('previousMrr')).mrrEurCents,
    currentEurCents: (await stored('currentMrr')).mrrEurCents,
    largestLoss: largest
      ? {
          customerId: largest.customerId,
          changeEurCents: largest.mrrChangeEurCents,
        }
      : null,
  };
  let { evidence } = answer;
  let explanation;
  if (expected.followUp) {
    const child = `${id}-next`;
    await send(`/${id}/follow-ups`, {
      ...expected.followUp,
      investigationId: child,
    });
    const next = (await send(`/${child}/answer`)).answer;
    if (expected.churn)
      figures.churn = {
        churnedCustomers: next.value.churnedCustomers,
        startingCustomers: next.value.startingCustomers,
      };
    if (expected.largestFall) {
      const [row] = [...next.comparison.rows].sort(
        (a, b) => a.mrrChangeEurCents - b.mrrChangeEurCents,
      );
      figures.largestFall = {
        country: row.country,
        changeEurCents: row.mrrChangeEurCents,
      };
    }
    if (expected.explanation) {
      evidence = next.evidence;
      explanation = judgeExplanation(expected, next);
    }
  }
  const found = new Set(
    evidence.flatMap(({ sourceRef, content }) => [
      sourceRef.split(':')[0],
      content?.documentId,
      ...(content?.rows ?? []).map((row) => row.recordId),
    ]),
  );
  return {
    id,
    wrong: Object.keys(figures).filter(
      (key) => JSON.stringify(figures[key]) !== JSON.stringify(expected[key]),
    ),
    missing: expected.sources.filter((source) => !found.has(source)),
    ...(explanation ? { explanation } : {}),
  };
}
