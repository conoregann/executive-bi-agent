import {
  crossSourceFollowUp,
  type CrossSourceDependencies,
} from './cross-source.js';
import { readCrossSourceAnswer } from './cross-source.js';
export { bounded } from './cross-source.js';
export { readCrossSourceAnswer };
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
import { churnFollowUp, synthesizeChurnFollowUpAnswer } from './churn.js';
export { synthesizeChurnFollowUpAnswer };
import {
  InvestigationEngine,
  type FollowUpRecord,
  type InvestigationSource,
  type ToolResult,
} from './engine.js';
import type {
  CustomerFollowUpRecord,
  CustomerFollowUpPlan,
  CountryFollowUpRecord,
  CountryFollowUpPlan,
} from '@executive-bi/schemas';
import {
  customerFollowUp,
  synthesizeCustomerFollowUpAnswer,
} from './customer.js';
export { synthesizeCustomerFollowUpAnswer };
import { countryFollowUp, synthesizeCountryFollowUpAnswer } from './country.js';
export { synthesizeCountryFollowUpAnswer };
import { mrrDecline, synthesizeMrrDeclineAnswer } from './mrr.js';
export { synthesizeMrrDeclineAnswer };
export type { InvestigationAnswerResult } from './mrr.js';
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
  getMrrTrend(input: unknown): Promise<ToolResult<unknown>>;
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
  steps:
    | readonly [
        'compare_mrr',
        'get_mrr_movement',
        'get_customer_mrr_movement',
        'breakdown_mrr_by_plan',
        'get_mrr_trend',
        'search_company_knowledge',
      ]
    // Investigations saved before the trend was added.
    | readonly [
        'compare_mrr',
        'get_mrr_movement',
        'get_customer_mrr_movement',
        'breakdown_mrr_by_plan',
        'search_company_knowledge',
      ];
  maximumToolCalls: number;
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

/** What starting or continuing an investigation returns. */
export type InvestigationResult =
  | {
      status: 'completed' | 'blocked';
      record: StoredRecord;
      warnings: readonly string[];
      error?: string;
    }
  | {
      status: 'invalid_request' | 'unsupported' | 'invalid_parent' | 'conflict';
      error?: string;
    };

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
  ownerId: string;
  /** Whether the owner shared it. Follow-ups are shared through their root. */
  shared: boolean;
  record?: StoredRecord;
  evidence: readonly InvestigationEvidence[];
}

export interface InvestigationStore {
  /** Saves the plan and its owner together, or neither. */
  reserve(plan: StoredPlan, ownerId: string): Promise<boolean>;
  finalize(
    investigationId: string,
    record: StoredRecord,
    evidence: readonly InvestigationEvidence[],
  ): Promise<void>;
  get(investigationId: string): Promise<StoredInvestigation | undefined>;
  /** One owner's completed MRR investigations, newest first. */
  list(ownerId: string, limit: number): Promise<readonly SavedInvestigation[]>;
  /** Every completed follow-up below an investigation, in the order asked. */
  followUps(investigationId: string): Promise<readonly StoredRecord[]>;
  /** Returns false unless this owner has the investigation. */
  setShared(
    investigationId: string,
    ownerId: string,
    shared: boolean,
  ): Promise<boolean>;
}

export interface SavedInvestigation {
  record: StoredRecord;
  createdAt: string;
}

export class InMemoryInvestigationStore implements InvestigationStore {
  // In the order they were reserved.
  private readonly records = new Map<
    string,
    StoredInvestigation & { createdAt: string }
  >();

  async reserve(plan: StoredPlan, ownerId: string): Promise<boolean> {
    if (this.records.has(plan.investigationId)) return false;
    this.records.set(plan.investigationId, {
      plan,
      ownerId,
      shared: false,
      evidence: [],
      createdAt: new Date().toISOString(),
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

  async list(ownerId: string, limit: number): Promise<SavedInvestigation[]> {
    return [...this.records.values()]
      .reverse()
      .flatMap(({ record, createdAt, ...stored }) =>
        stored.ownerId === ownerId &&
        record?.kind === 'mrr_decline' &&
        record.status === 'completed'
          ? [{ record: structuredClone(record), createdAt }]
          : [],
      )
      .slice(0, limit);
  }

  async followUps(investigationId: string): Promise<StoredRecord[]> {
    const path = new Set([investigationId]);
    return [...this.records.values()].flatMap(({ record }) => {
      if (
        !record ||
        !('parentInvestigationId' in record) ||
        !path.has(record.parentInvestigationId) ||
        record.status !== 'completed'
      )
        return [];
      path.add(record.investigationId);
      return [structuredClone(record)];
    });
  }

  async setShared(
    investigationId: string,
    ownerId: string,
    shared: boolean,
  ): Promise<boolean> {
    const stored = this.records.get(investigationId);
    if (stored?.ownerId !== ownerId) return false;
    this.records.set(investigationId, { ...stored, shared });
    return true;
  }
}

/**
 * Runs the approved MRR-decline plan with injected controlled tools. The
 * orchestration layer keeps evidence-bearing structured analytics separate from
 * knowledge retrieval and never generates a causal explanation.
 */
export class MrrDeclineInvestigationService {
  private readonly engine: InvestigationEngine;

  /** Every follow-up a caller can request, by the kind of record it stores. */
  private readonly followUps: Record<
    FollowUpRecord['kind'],
    (
      parent: InvestigationSource,
      input: unknown,
      viewer: KnowledgeViewer,
    ) => Promise<InvestigationResult>
  > = {
    customer_churn_follow_up: (parent, input) =>
      this.engine.followUp(churnFollowUp, parent, input),
    mrr_country_follow_up: (parent, input) =>
      this.engine.followUp(countryFollowUp, parent, input),
    mrr_customer_follow_up: (parent, input) =>
      this.engine.followUp(customerFollowUp, parent, input),
    mrr_cross_source: (parent, input, viewer) =>
      this.engine.plannedFollowUp(
        crossSourceFollowUp(this.crossSource, viewer),
        parent,
        input,
      ),
  };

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
    viewer: KnowledgeViewer,
    ownerId: string,
  ): Promise<InvestigationResult> {
    return this.engine.start(mrrDecline, input, viewer, ownerId);
  }

  /** Another user's investigation looks the same as one that does not exist. */
  /**
   * Finds an investigation the user owns, or one that its owner shared. The
   * caller still checks the user's current customers and documents.
   */
  async getInvestigation(
    investigationId: string,
    userId: string,
  ): Promise<
    | ({ status: 'ok'; owned: boolean; shared: boolean } & InvestigationSource)
    | { status: 'not_found' }
  > {
    const stored = await this.store.get(investigationId);
    if (!stored?.record) return { status: 'not_found' };
    const owned = stored.ownerId === userId;
    const source = await this.withParent(stored, stored.record);
    let root: InvestigationSource | undefined = source;
    while (root && 'parentInvestigationId' in root.record) root = root.parent;
    const shared = root?.shared === true;
    return owned || shared
      ? { status: 'ok', ...source, owned, shared }
      : { status: 'not_found' };
  }

  listInvestigations(ownerId: string, limit: number) {
    return this.store.list(ownerId, limit);
  }

  listFollowUps(investigationId: string) {
    return this.store.followUps(investigationId);
  }

  setShared(investigationId: string, ownerId: string, shared: boolean) {
    return this.store.setShared(investigationId, ownerId, shared);
  }

  /** Access to a child covers the immutable parents its answer relies on. */
  private async withParent(
    { ownerId, shared, evidence }: StoredInvestigation,
    record: StoredRecord,
  ): Promise<InvestigationSource> {
    if (!('parentInvestigationId' in record))
      return { ownerId, shared, record, evidence };
    const parent = await this.store.get(record.parentInvestigationId);
    return {
      ownerId,
      shared,
      record,
      evidence,
      parent: parent?.record && (await this.withParent(parent, parent.record)),
    };
  }

  /** Continues a completed investigation with the kind the input names. */
  async followUp(
    parentId: string,
    userId: string,
    input: unknown,
    viewer: KnowledgeViewer,
  ): Promise<InvestigationResult | { status: 'not_found' }> {
    const parent = await this.getInvestigation(parentId, userId);
    if (parent.status !== 'ok') return parent;
    // Sharing lets others read, never add to the path.
    if (!parent.owned) return { status: 'not_found' };
    const kind =
      typeof input === 'object' && input !== null && 'kind' in input
        ? input.kind
        : undefined;
    if (typeof kind !== 'string' || !Object.hasOwn(this.followUps, kind))
      return {
        status: 'invalid_request',
        error: `Choose a follow-up kind: ${Object.keys(this.followUps).join(', ')}.`,
      };
    return this.followUps[kind as FollowUpRecord['kind']](
      parent,
      input,
      viewer,
    );
  }
}

/** Rebuilds an answer from retained evidence. No tool runs on a read. */
export function readAnswer({ record, evidence, parent }: InvestigationSource) {
  switch (record.kind) {
    case 'mrr_decline':
      return synthesizeMrrDeclineAnswer(record, evidence);
    case 'customer_churn_follow_up':
      return synthesizeChurnFollowUpAnswer(record, evidence);
    case 'mrr_country_follow_up':
      return synthesizeCountryFollowUpAnswer(record, evidence, parent);
    case 'mrr_customer_follow_up':
      return synthesizeCustomerFollowUpAnswer(record, evidence, parent);
    case 'mrr_cross_source':
      return readCrossSourceAnswer(record, evidence, parent);
  }
}
