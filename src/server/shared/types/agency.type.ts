export interface SharedAgencyStep {
  id: string;
  name: string;
  description?: string | null;
  order: number;
  agent?: { id: string; name?: string | null } | null;
  isQualityGate?: boolean;
  returnToStepId?: string | null;
  maxRetries?: number;
}

export interface SharedAgency {
  id: string;
  name: string;
  description?: string | null;
  outputPath?: string | null;
  outputFormat?: string;
  parentAgencyId?: string | null;
  triggerFolder?: string | null;
  enableDirectChat?: boolean;
  steps: SharedAgencyStep[];
}
