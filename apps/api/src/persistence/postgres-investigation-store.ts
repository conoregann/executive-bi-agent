import type { Pool } from 'pg';

import type {
  StoredPlan,
  StoredRecord,
  InvestigationStore,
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
  async reserve(
    plan: StoredPlan,
    accessTokenHash: string,
    ownerId?: string,
  ): Promise<boolean> {
    const result = await this.pool.query(
      `WITH reserved AS (
         INSERT INTO app.investigations (investigation_id, plan, access_token_hash)
         VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (investigation_id) DO NOTHING
         RETURNING investigation_id
       ), owned AS (
         INSERT INTO app.investigation_owners (investigation_id, user_id)
         SELECT investigation_id, $4::text FROM reserved
         WHERE $4::text IS NOT NULL
       )
       SELECT investigation_id FROM reserved`,
      [
        plan.investigationId,
        JSON.stringify(plan),
        accessTokenHash,
        ownerId ?? null,
      ],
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

  async get(investigationId: string): Promise<StoredInvestigation | undefined> {
    const result = await this.pool.query(
      `SELECT plan, access_token_hash, record, evidence, user_id AS owner_id
       FROM app.investigations
       LEFT JOIN app.investigation_owners USING (investigation_id)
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
      accessTokenHash: String(row.access_token_hash),
      ...(typeof row.owner_id === 'string' ? { ownerId: row.owner_id } : {}),
      ...(record === undefined ? {} : { record }),
      evidence,
    };
  }
}
