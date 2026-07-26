export type SharedAgencyStep = {
  id: string;
  name: string;
  description?: string | null;
  stepKind?: 'normal' | 'final';
  order: number;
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
  triggerFolder?: string | null;
  steps?: SharedAgencyStep[];
};
