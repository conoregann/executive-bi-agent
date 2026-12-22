import {
  crossSourceFollowUp,
  type CrossSourceDependencies,
} from './cross-source.js';
export { readCrossSourceAnswer } from './cross-source.js';
import type {
  CrossSourceRecord,
  CrossSourcePlan,
  InvestigationEvidence,
  MrrEvidenceRoles,
} from '@executive-bi/schemas';
import type {
  ChurnFollowUpRecord,
  ChurnFollowUpPlan,
} from '@executive-bi/schemas';
import { churnFollowUp } from './churn.js';
export { synthesizeChurnFollowUpAnswer } from './churn.js';
import {
  hashToken,
  InvestigationEngine,
  type InvestigationSource,
  type ToolResult,
} from './engine.js';
import type {
  CustomerFollowUpRecord,
  CustomerFollowUpPlan,
  CountryFollowUpRecord,
  CountryFollowUpPlan,
} from '@executive-bi/schemas';
import { customerFollowUp } from './customer.js';
export { synthesizeCustomerFollowUpAnswer } from './customer.js';
import { countryFollowUp } from './country.js';
export { synthesizeCountryFollowUpAnswer } from './country.js';
import { mrrDecline } from './mrr.js';
export {
  synthesizeMrrDeclineAnswer,
  type InvestigationAnswerResult,
} from './mrr.js';
import { timingSafeEqual } from 'node:crypto';
export type KnowledgeViewer = {
  role: 'admin' | 'restricted';
  customerIds: readonly string[];
};

/** Receives errors that become warnings or a blocked record. */
export type StepFailureReporter = (step: string, error: unknown) => void;

export const INVESTIGATION_DEFINITION_VERSION = '1.1.0';

type MrrComparison = {
  absoluteChangeEurCents: number;
};

type MrrMovement = {
  reconciles: boolean;
};

type CustomerMrrMovement = {
  rows: readonly {
    customerId: string;
    mrrChangeEurCents: number;
  }[];
};

type MrrBreakdown = {
  reconciles: boolean;
};

type KnowledgeSearch = {
  status: 'ok' | 'invalid_request';
  hits: readonly { evidence: InvestigationEvidence }[];
  warnings: readonly string[];
};

export interface MrrDeclineTools {
  compareMrr(input: unknown): Promise<ToolResult<MrrComparison>>;
  getMrrMovement(input: unknown): Promise<ToolResult<MrrMovement>>;
  getCustomerMrrMovement(
    input: unknown,
  ): Promise<ToolResult<CustomerMrrMovement>>;
  breakdownMrr(input: unknown): Promise<ToolResult<MrrBreakdown>>;
  searchCompanyKnowledge(
    input: unknown,
    viewer: KnowledgeViewer,
  ): Promise<KnowledgeSearch>;
  getCustomerCountryContributions?(
    input: unknown,
  ): Promise<ToolResult<unknown>>;
  compareCountryMrr?(input: unknown): Promise<ToolResult<unknown>>;
  getCustomerChurnRate?(input: unknown): Promise<ToolResult<unknown>>;
}

export interface MrrDeclineInvestigationRequest {
  investigationId: string;
  month: string;
  permittedCustomerIds?: readonly string[];
}

export interface InvestigationPlan {
  investigationId: string;
  steps: readonly [
    'compare_mrr',
    'get_mrr_movement',
    'get_customer_mrr_movement',
    'breakdown_mrr_by_plan',
    'search_company_knowledge',
  ];
  maximumToolCalls: 5;
}

export interface InvestigationRecord {
  investigationId: string;
  kind: 'mrr_decline';
  month: string;
  permittedCustomerIds: readonly string[];
  plan: InvestigationPlan;
  status: 'completed' | 'blocked';
  evidenceIds: readonly string[];
  evidenceRoles?: MrrEvidenceRoles;
  warnings: readonly string[];
  driverCustomerIds: readonly string[];
}

export interface MrrDeclineInvestigationResult {
  status: 'completed' | 'blocked' | 'invalid_request';
  record?: InvestigationRecord;
  warnings: readonly string[];
  error?: string;
  accessToken?: string;
}

export interface FollowUpContextResult {
  status: 'ok' | 'not_found' | 'forbidden' | 'scope_mismatch';
  record?: InvestigationRecord;
  error?: string;
}

export type StoredRecord =
  | ChurnFollowUpRecord
  | CrossSourceRecord
  | InvestigationRecord
  | CountryFollowUpRecord
  | CustomerFollowUpRecord;
export type StoredPlan =
  | ChurnFollowUpPlan
  | CrossSourcePlan
  | InvestigationPlan
  | CountryFollowUpPlan
  | CustomerFollowUpPlan;

export interface StoredInvestigation {
  plan: StoredPlan;
  accessTokenHash: string;
  ownerId?: string;
  record?: StoredRecord;
  evidence: readonly InvestigationEvidence[];
}

export interface InvestigationStore {
  /** Saves the plan and its owner together, or neither. */
  reserve(
    plan: StoredPlan,
    accessTokenHash: string,
    ownerId?: string,
  ): Promise<boolean>;
  finalize(
    investigationId: string,
    record: StoredRecord,
    evidence: readonly InvestigationEvidence[],
  ): Promise<void>;
  get(investigationId: string): Promise<StoredInvestigation | undefined>;
}

export class InMemoryInvestigationStore implements InvestigationStore {
  private readonly records = new Map<string, StoredInvestigation>();

  async reserve(
    plan: StoredPlan,
    accessTokenHash: string,
    ownerId?: string,
  ): Promise<boolean> {
    if (this.records.has(plan.investigationId)) return false;
    this.records.set(plan.investigationId, {
      plan,
      accessTokenHash,
      ...(ownerId === undefined ? {} : { ownerId }),
      evidence: [],
    });
    return true;
  }

  async finalize(
    investigationId: string,
    record: StoredRecord,
    evidence: readonly InvestigationEvidence[],
  ): Promise<void> {
    const existing = this.records.get(investigationId);
    if (!existing || existing.record)
      throw new Error('Investigation cannot be finalized.');
    this.records.set(investigationId, {
      ...existing,
      record,
      evidence: structuredClone(evidence),
    });
  }

  async get(investigationId: string): Promise<StoredInvestigation | undefined> {
    const stored = this.records.get(investigationId);
    return stored === undefined ? undefined : structuredClone(stored);
  }
}

/**
 * Runs the approved MRR-decline plan with injected controlled tools. The
 * orchestration layer keeps evidence-bearing structured analytics separate from
 * knowledge retrieval and never generates a causal explanation.
 */
export class MrrDeclineInvestigationService {
  private readonly engine: InvestigationEngine;

  constructor(
    tools: MrrDeclineTools,
    private readonly store: InvestigationStore = new InMemoryInvestigationStore(),
    private readonly crossSource?: CrossSourceDependencies,
    onStepFailure?: StepFailureReporter,
  ) {
    this.engine = new InvestigationEngine(tools, store, onStepFailure);
  }

  async start(
    input: unknown,
    viewer?: KnowledgeViewer,
    ownerId?: string,
  ): Promise<MrrDeclineInvestigationResult> {
    const result = await this.engine.start(mrrDecline, input, viewer, ownerId);
    if (result.status === 'conflict')
      return {
        status: 'invalid_request',
        warnings: [],
        error: 'investigationId has already been used.',
      };
    return result.status === 'invalid_request'
      ? { ...result, warnings: [] }
      : result;
  }

  async getInvestigation(
    investigationId: string,
    accessToken: string,
  ): Promise<
    | ({ status: 'ok' } & InvestigationSource)
    | { status: 'not_found' | 'forbidden' }
  > {
    const stored = await this.store.get(investigationId);
    if (!stored?.record) return { status: 'not_found' };
    const suppliedHash = Buffer.from(hashToken(accessToken), 'hex');
    const expectedHash = Buffer.from(stored.accessTokenHash, 'hex');
    if (
      suppliedHash.length !== expectedHash.length ||
      !timingSafeEqual(suppliedHash, expectedHash)
    )
      return { status: 'forbidden' };
    return {
      status: 'ok',
      ownerId: stored.ownerId,
      ...(await this.withParent(stored.record, stored.evidence)),
    };
  }

  /** Access to a child covers the immutable parents its answer relies on. */
  private async withParent(
    record: StoredRecord,
    evidence: readonly InvestigationEvidence[],
  ): Promise<InvestigationSource> {
    if (!('parentInvestigationId' in record)) return { record, evidence };
    const parent = await this.store.get(record.parentInvestigationId);
    return {
      record,
      evidence,
      parent:
        parent?.record &&
        (await this.withParent(parent.record, parent.evidence)),
    };
  }

  async getFollowUpContext(
    investigationId: string,
    accessToken: string,
    month: string,
    permittedCustomerIds: readonly string[],
  ): Promise<FollowUpContextResult> {
    const found = await this.getInvestigation(investigationId, accessToken);
    if (found.status !== 'ok') {
      if (found.status === 'forbidden') return { status: 'forbidden' };
      return {
        status: 'not_found',
        error: 'No completed investigation exists for investigationId.',
      };
    }
    if (
      found.record.status !== 'completed' ||
      found.record.kind !== 'mrr_decline'
    )
      return { status: 'not_found' };
    if (
      found.record.month !== month ||
      !sameScope(found.record.permittedCustomerIds, permittedCustomerIds)
    )
      return { status: 'scope_mismatch' };
    return { status: 'ok', record: found.record };
  }

  async startChurnFollowUp(parentId: string, token: string, input: unknown) {
    const parent = await this.getInvestigation(parentId, token);
    if (parent.status !== 'ok') return { status: 'not_found' as const };
    return this.engine.followUp(churnFollowUp, parent, input);
  }

  async startCountryFollowUp(parentId: string, token: string, input: unknown) {
    const parent = await this.getInvestigation(parentId, token);
    if (parent.status !== 'ok') return { status: 'not_found' as const };
    return this.engine.followUp(countryFollowUp, parent, input);
  }

  async startCustomerFollowUp(parentId: string, token: string, input: unknown) {
    const parent = await this.getInvestigation(parentId, token);
    if (parent.status !== 'ok') return { status: 'not_found' as const };
    return this.engine.followUp(customerFollowUp, parent, input);
  }

  async startCrossSourceFollowUp(
    parentId: string,
    token: string,
    input: unknown,
    viewer?: KnowledgeViewer,
  ) {
    const parent = await this.getInvestigation(parentId, token);
    if (parent.status !== 'ok') return { status: 'not_found' as const };
    return this.engine.plannedFollowUp(
      crossSourceFollowUp(
        this.crossSource,
        viewer ?? {
          role: 'restricted',
          customerIds: parent.record.permittedCustomerIds,
        },
      ),
      parent,
      input,
    );
  }
}

function sameScope(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length &&
    new Set(left).size === left.length &&
    new Set(right).size === right.length &&
    left.every((id) => right.includes(id))
  );
}
