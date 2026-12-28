import type { StepKind } from '@/server/shared/constants/step-kind.constants';

export type StepMaxRetriesExceededPolicy = 'fail' | 'bypass';

export type StepPreCheckConfig = {
  mode?: 'auto';
  command?: string;
  toolName?: string;
  args?: Record<string, unknown>;
  timeoutMs?: number;
};

export type StepStationConfig = {
  onMaxRetriesExceeded?: StepMaxRetriesExceededPolicy;
  preCheck?: StepPreCheckConfig;
};

export type SharedAgencyStep = {
  id: string;
  name: string;
  description?: string | null;
  stepKind?: StepKind;
  agent?: { id: string; name?: string | null } | null;
  subAgency?: { id: string; name?: string | null } | null;
  parentId?: string | null;
  returnStepId?: string | null;
  numberOfReexecutions?: number | null;
  allowedNextStepIds: string[];
  maxRetries?: number;
  stationConfig?: StepStationConfig | null;
  parallelChildren?: SharedAgencyStep[];
};

export type SharedAgency = {
  id: string;
  name: string;
  description?: string | null;
  outputPath?: string | null;
  outputFormat?: string | null;
  parentAgencyId?: string | null;
  entryStepId?: string | null;
  triggerFolder?: string | null;
  cloudEnabled?: boolean;
  continuousLoop?: boolean;
  steps?: SharedAgencyStep[];
};
