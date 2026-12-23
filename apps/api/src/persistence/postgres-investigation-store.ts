import type { Pool } from 'pg';

import type {
  StoredPlan,
  StoredRecord,
  InvestigationStore,
  SavedInvestigation,
  StoredInvestigation,
} from '@executive-bi/investigations';
import {
  investigationEvidenceSchema,
  storedInvestigationRecordSchema,
  type InvestigationEvidence,
} from '@executive-bi/schemas';

/** The app's write boundary never queries analytics tables or accepts SQL text. */
export class PostgresInvestigationStore implements InvestigationStore {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  /** One statement, so an investigation is never saved without its owner. */
  async reserve(plan: StoredPlan, ownerId: string): Promise<boolean> {
    const result = await this.pool.query(
      `WITH reserved AS (
         INSERT INTO app.investigations (investigation_id, plan)
         VALUES ($1, $2::jsonb)
         ON CONFLICT (investigation_id) DO NOTHING
         RETURNING investigation_id
       ), owned AS (
         INSERT INTO app.investigation_owners (investigation_id, user_id)
         SELECT investigation_id, $3::text FROM reserved
       )
       SELECT investigation_id FROM reserved`,
      [plan.investigationId, JSON.stringify(plan), ownerId],
    );
    return result.rowCount === 1;
  }

  async finalize(
    investigationId: string,
    record: StoredRecord,
    evidence: readonly InvestigationEvidence[],
  ): Promise<void> {
    if (
      record.investigationId !== investigationId ||
      !evidence.every(
        (item, index) => item.evidenceId === record.evidenceIds[index],
      ) ||
      evidence.length !== record.evidenceIds.length
    ) {
      throw new Error('Investigation evidence does not match its record.');
    }
    const result = await this.pool.query(
      `UPDATE app.investigations
       SET record = $2::jsonb, evidence = $3::jsonb, finalized_at = now()
       WHERE investigation_id = $1 AND record IS NULL`,
      [investigationId, JSON.stringify(record), JSON.stringify(evidence)],
    );
    if (result.rowCount !== 1)
      throw new Error('Investigation cannot be finalized.');
  }

  /** Investigations saved before owners existed are not found. */
  async get(investigationId: string): Promise<StoredInvestigation | undefined> {
    const result = await this.pool.query(
      `SELECT plan, record, evidence, user_id AS owner_id, shared_at IS NOT NULL AS shared
       FROM app.investigations
       JOIN app.investigation_owners USING (investigation_id)
       WHERE investigation_id = $1`,
      [investigationId],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) return undefined;
    const plan = row.plan as StoredPlan;
    const record =
      row.record === null
        ? undefined
        : storedInvestigationRecordSchema.parse(row.record);
    const evidence = investigationEvidenceSchema.array().parse(row.evidence);
    return {
      plan,
      ownerId: String(row.owner_id),
      shared: row.shared === true,
      ...(record === undefined ? {} : { record }),
      evidence,
    };
  }

  async list(
    ownerId: string,
    limit: number,
  ): Promise<readonly SavedInvestigation[]> {
    const { rows } = await this.pool.query<{
      record: unknown;
      created_at: Date;
    }>(
      `SELECT record, created_at
       FROM app.investigations
       JOIN app.investigation_owners USING (investigation_id)
       WHERE user_id = $1 AND record->>'kind' = 'mrr_decline' AND record->>'status' = 'completed'
       ORDER BY created_at DESC, investigation_id
       LIMIT $2`,
      [ownerId, limit],
    );
    return rows.flatMap((row) =>
      readable(row.record).map((record) => ({
        record,
        createdAt: row.created_at.toISOString(),
      })),
    );
  }

  async followUps(investigationId: string): Promise<readonly StoredRecord[]> {
    const { rows } = await this.pool.query<{ record: unknown }>(
      `WITH RECURSIVE path AS (
         SELECT investigation_id, record, created_at
         FROM app.investigations
         WHERE record->>'parentInvestigationId' = $1
         UNION ALL
         SELECT child.investigation_id, child.record, child.created_at
         FROM app.investigations AS child
         JOIN path ON child.record->>'parentInvestigationId' = path.investigation_id
       )
       SELECT record FROM path
       WHERE record->>'status' = 'completed'
       ORDER BY created_at, investigation_id`,
      [investigationId],
    );
    return rows.flatMap((row) => readable(row.record));
  }

  async setShared(
    investigationId: string,
    ownerId: string,
    shared: boolean,
  ): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE app.investigation_owners
       SET shared_at = CASE WHEN $3 THEN COALESCE(shared_at, now()) END
       WHERE investigation_id = $1 AND user_id = $2`,
      [investigationId, ownerId, shared],
    );
    return result.rowCount === 1;
  }
}

/** Lists leave out records in a form that is no longer supported. */
function readable(value: unknown): StoredRecord[] {
  const parsed = storedInvestigationRecordSchema.safeParse(value);
  return parsed.success ? [parsed.data] : [];
}
