export type SharedAgencyStep = {
  id: string;
  name: string;
  description?: string | null;
  order: number;
  agent?: { id: string; name?: string | null } | null;
  subAgency?: { id: string; name?: string | null } | null;
  parentId?: string | null;
  numberOfReexecutions?: number | null;
  isQualityGate?: boolean;
  returnToStepId?: string | null;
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
  triggerFolder?: string | null;
  steps?: SharedAgencyStep[];
};
