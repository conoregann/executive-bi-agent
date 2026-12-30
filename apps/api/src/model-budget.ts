import type { InvestigationModel } from '@executive-bi/ai';
import type { Pool } from 'pg';

/** Every caller already continues without the model when a call fails. */
export class ModelBudgetError extends Error {
  readonly code = 'budget_spent';
}

export interface ModelBudget {
  /** Takes one call from today's budget, or returns false when none is left. */
  spend(): Promise<boolean>;
}

/** Counts in the database, so a restart or a second process adds no calls. */
export class PostgresModelBudget implements ModelBudget {
  constructor(
    private readonly pool: Pick<Pool, 'query'>,
    private readonly callsPerDay: number,
  ) {}

  async spend(): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO app.model_usage AS used (day, calls)
       SELECT (now() AT TIME ZONE 'UTC')::date, 1 WHERE $1::integer > 0
       ON CONFLICT (day) DO UPDATE SET calls = used.calls + 1
       WHERE used.calls < $1::integer`,
      [this.callsPerDay],
    );
    return result.rowCount === 1;
  }
}

/** Counts a call before it is made, so a failed one is also paid for. */
export function withBudget(
  model: InvestigationModel,
  budget: ModelBudget,
): InvestigationModel {
  return {
    async complete(phase, input, signal) {
      if (!(await budget.spend()))
        throw new ModelBudgetError('The daily model budget is used up.');
      return model.complete(phase, input, signal);
    },
  };
}
