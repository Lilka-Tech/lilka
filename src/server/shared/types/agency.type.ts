import type { StepKind } from '@/server/shared/constants/step-kind.constants';

export type SharedAgencyStep = {
  id: string;
  name: string;
  description?: string | null;
  stepKind?: StepKind;
  agent?: { id: string; name?: string | null } | null;
  subAgency?: { id: string; name?: string | null } | null;
  parentId?: string | null;
  numberOfReexecutions?: number | null;
  allowedNextStepIds: string[];
  maxRetries?: number;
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
  steps?: SharedAgencyStep[];
};
