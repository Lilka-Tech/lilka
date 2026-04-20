export interface StepSnapshotData {
  name: string;
  description: string | null;
  order: number;
  agentId: string | null;
  subAgencyId: string | null;
  parentStepName: string | null;
  returnToStepName: string | null;
  isQualityGate: boolean;
  maxRetries: number;
  numberOfReexecutions: number | null;
}

export interface SnapshotData {
  name: string;
  description: string;
  outputPath: string | null;
  outputFormat: string;
  enableDirectChat: boolean;
  steps: StepSnapshotData[];
}
