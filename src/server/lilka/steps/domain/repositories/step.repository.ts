import type { StepKind } from '@/server/shared/constants/step-kind.constants';
import type { StepStationConfig } from '@/server/shared/types/agency.type';
import type { CurationStage } from '../curation-stage';
import { StepEntity } from '../entities/step.entity';

export type StepCreateData = {
  curationStage?: CurationStage | null;
  agencyId: string;
  agentId?: string;
  subAgencyId?: string;
  name: string;
  description?: string;
  parentId?: string;
  numberOfReexecutions?: number;
  allowedNextStepIds?: string[];
  returnStepId?: string | null;
  maxRetries?: number;
  stepKind?: StepKind;
  stationConfig?: StepStationConfig | null;
};

export type ParallelTaskDefinition = {
  id?: string;
  name: string;
  description: string;
  agentId: string;
  maxRetries?: number;
  stationConfig?: StepStationConfig | null;
};

export type StepUpdateData = {
  curationStage?: CurationStage | null;
  id: string;
  name?: string;
  description?: string;
  agentId?: string | null;
  subAgencyId?: string | null;
  parentId?: string | null;
  numberOfReexecutions?: number;
  allowedNextStepIds?: string[];
  returnStepId?: string | null;
  maxRetries?: number;
  stepKind?: StepKind;
  stationConfig?: StepStationConfig | null;
  executionContext?: Record<string, unknown>;
  /** Transient editor input. Persisted as child steps, not as an entity column. */
  parallelAgentIds?: string[];
  /** Structured work items executed concurrently inside one flow step. */
  parallelTasks?: ParallelTaskDefinition[];
};

export abstract class StepRepository {
  /** Runs all repository operations through the same database transaction. */
  runInTransaction<T>(work: (repository: StepRepository) => Promise<T>): Promise<T> {
    return work(this);
  }

  /**
   * Rewrites every durable reference from duplicate step IDs to the canonical
   * ID. Returning false means the adapter cannot prove that deletion is safe.
   */
  async remapStepReferences(_duplicateIds: string[], _canonicalId: string): Promise<boolean> {
    return false;
  }

  abstract findAll(options?: { limit?: number; offset?: number }): Promise<{ data: StepEntity[]; total: number }>;
  abstract findById(id: string): Promise<StepEntity | null>;
  abstract findByAgency(agencyId: string): Promise<StepEntity[]>;
  abstract findSequenceByAgency(agencyId: string): Promise<StepEntity[]>;
  abstract create(data: StepCreateData): Promise<StepEntity>;
  abstract update(data: StepUpdateData): Promise<StepEntity | null>;
  abstract delete(id: string): Promise<import('typeorm').DeleteResult>;
  abstract findByAgencyIdOrdered(agencyId: string, deep: boolean): Promise<StepEntity[]>;
  abstract findByAgencyIdsOrdered(agencyIds: string[]): Promise<StepEntity[]>;
  abstract findRootStepsByAgency(agencyId: string): Promise<StepEntity[]>;
  abstract findChildrenByParentId(parentId: string): Promise<StepEntity[]>;
}
