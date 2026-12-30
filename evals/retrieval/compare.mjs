// Compares the documents that keyword search finds for the known answers with the
// most that any other ranking could find under the same customer, access, and period
// rules. Embeddings only rank, so they cannot pass that limit. Uses no model.
import { readFile } from 'node:fs/promises';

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

const { answers } = JSON.parse(
  await readFile(new URL('../questions/answers.json', import.meta.url), 'utf8'),
);
const { company } = generateCompany();
const { documents } = await loadSyntheticMrrDeclineDependencies();
const known = new Set(documents.map(({ documentId }) => documentId));

/** The documents each known answer cites, by its ID. */
async function cited(corpus) {
  const api = signedIn(
    createMrrDeclineApi(
      { snapshot: company, documents: corpus },
      new MemoryAccess(),
      undefined,
      createOperationalRepository(company.operations),
    ),
  );
  const send = async (path, body) => {
    const response = await api.fetch(
      new Request(`http://api.test/v1/investigations${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response.json();
  };
  const found = new Map();
  for (const [id, { month, customerIds, followUp }] of Object.entries(
    answers,
  )) {
    await send('', {
      investigationId: id,
      month,
      ...(customerIds.length ? { permittedCustomerIds: customerIds } : {}),
    });
    let read = id;
    // Only this follow-up searches documents again. The others cite the first answer.
    if (followUp?.kind === 'mrr_cross_source') {
      read = `${id}-next`;
      await send(`/${id}/follow-ups`, { ...followUp, investigationId: read });
    }
    const { evidence } = (await send(`/${read}/answer`)).answer;
    found.set(
      id,
      new Set(
        evidence.flatMap(({ type, sourceRef }) =>
          type === 'document_chunk' ? [sourceRef.split(':chunk:')[0]] : [],
        ),
      ),
    );
  }
  return found;
}

// A search returns five excerpts at most. With more to choose from, padding would no
// longer show the limit, so measure it another way then.
const tagged = documents.filter(({ customerIds }) => customerIds?.length);
if (tagged.length > 5 || tagged.some(({ content }) => content.length > 1_000))
  throw new Error('Too many documents to measure the limit by padding them.');
/** Every word the application searches for, so that no document is ranked out. */
const SEARCHED = 'cancelled pricing payment support budget cancellation';
const keyword = await cited(documents);
const best = await cited(
  documents.map((item) => ({
    ...item,
    content: `${SEARCHED}\n\n${item.content}`,
  })),
);

const documentsOf = (found) =>
  [...found.values()].map((ids) => [...ids].sort());
const report = { label: 'synthetic', expected: 0, keyword: 0, best: 0 };
const missed = [];
for (const [id, { sources }] of Object.entries(answers))
  for (const source of sources.filter((item) => known.has(item))) {
    report.expected += 1;
    if (keyword.get(id).has(source)) report.keyword += 1;
    if (best.get(id).has(source)) report.best += 1;
    else missed.push({ id, source, reason: 'left out by the rules' });
    if (best.get(id).has(source) && !keyword.get(id).has(source))
      missed.push({ id, source, reason: 'left out by keyword search' });
  }
report.sameDocuments =
  JSON.stringify(documentsOf(keyword)) === JSON.stringify(documentsOf(best));
console.log(JSON.stringify({ ...report, missed }, null, 2));
