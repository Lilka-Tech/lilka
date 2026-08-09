import type { StepKind } from '@/server/shared/constants/step-kind.constants';
import { StepEntity } from '../entities/step.entity';

export type StepCreateData = {
  agencyId: string;
  agentId?: string;
  subAgencyId?: string;
  name: string;
  description?: string;
  order?: number;
  parentId?: string;
  numberOfReexecutions?: number;
  allowedNextStepIds?: string[];
  maxRetries?: number;
  stepKind?: StepKind;
};

export type StepUpdateData = {
  id: string;
  name?: string;
  description?: string;
  order?: number;
  agentId?: string | null;
  subAgencyId?: string | null;
  parentId?: string | null;
  numberOfReexecutions?: number;
  allowedNextStepIds?: string[];
  maxRetries?: number;
  stepKind?: StepKind;
  executionContext?: Record<string, unknown>;
  /** Transient editor input. Persisted as child steps, not as an entity column. */
  parallelAgentIds?: string[];
  /** Structured work items executed concurrently inside one flow step. */
  parallelTasks?: Array<{ id?: string; name: string; description: string; agentId: string; maxRetries?: number }>;
};

export abstract class StepRepository {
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
