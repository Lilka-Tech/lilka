export interface StepCreatePayload {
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

export interface CreatedStepRef {
  id: string;
}
