import { readFile } from 'node:fs/promises';
import type { SubscriptionMonthSnapshot } from '@executive-bi/analytics';
import type { KnowledgeDocument } from '@executive-bi/retrieval';

export interface SyntheticMrrDeclineDependencies {
  snapshot: SubscriptionMonthSnapshot;
  documents: readonly KnowledgeDocument[];
}

/**
 * Loads the explicitly labeled development fixtures used by this narrow API
 * boundary. Production data sources are intentionally outside this adapter.
 */
export async function loadSyntheticMrrDeclineDependencies(): Promise<SyntheticMrrDeclineDependencies> {
  const snapshotFile = await readFile(
    new URL(
      '../../../../../data/synthetic/subscription-month-2026.json',
      import.meta.url,
    ),
    'utf8',
  );
  return {
    snapshot: parseSyntheticSnapshot(JSON.parse(snapshotFile) as unknown),
    documents: await loadSyntheticKnowledgeDocuments(),
  };
}

export async function loadSyntheticKnowledgeDocuments(): Promise<
  readonly KnowledgeDocument[]
> {
  const directory = new URL(
    '../../../../../data/synthetic/knowledge/',
    import.meta.url,
  );
  const documents = JSON.parse(
    await readFile(new URL('documents.json', directory), 'utf8'),
  ) as {
    file: string;
    documentId: string;
    title: string;
    observedAt: string;
    customerIds?: string[];
  }[];
  return Promise.all(
    documents.map(async ({ file, customerIds, ...document }) => ({
      ...document,
      source: 'synthetic_knowledge',
      freshness: '2026-09-01T08:00:00Z',
      content: await readFile(new URL(file, directory), 'utf8'),
      ...(customerIds
        ? {
            customerIds,
            access: { audience: 'customers' as const, customerIds },
          }
        : { access: { audience: 'company' as const } }),
    })),
  );
}

function parseSyntheticSnapshot(value: unknown): SubscriptionMonthSnapshot {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    !('label' in value) ||
    !('freshness' in value) ||
    !('coverage' in value) ||
    !('rows' in value) ||
    typeof value.label !== 'string' ||
    !value.label.startsWith('Synthetic data') ||
    typeof value.freshness !== 'string' ||
    !Array.isArray(value.coverage) ||
    !Array.isArray(value.rows)
  ) {
    throw new Error(
      'Synthetic subscription snapshot is malformed or unlabeled.',
    );
  }
  return {
    freshness: value.freshness,
    coverage: value.coverage as SubscriptionMonthSnapshot['coverage'],
    rows: value.rows as SubscriptionMonthSnapshot['rows'],
  };
}
