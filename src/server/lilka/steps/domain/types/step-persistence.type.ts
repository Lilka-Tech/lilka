/** Persistence payload used by StepRepository.create(). */
export interface StepCreateData {
  agencyId: string;
  agentId?: string;
  subAgencyId?: string;
  name: string;
  description?: string;
  order?: number;
  parentId?: string;
  numberOfReexecutions?: number;
  isQualityGate?: boolean;
  returnToStepId?: string;
  maxRetries?: number;
}

/** Persistence payload used by StepRepository.update(). */
export interface StepUpdateData {
  id: string;
  name?: string;
  description?: string;
  order?: number;
  agentId?: string;
  subAgencyId?: string | null;
  numberOfReexecutions?: number;
  isQualityGate?: boolean;
  returnToStepId?: string | null;
  maxRetries?: number;
}
