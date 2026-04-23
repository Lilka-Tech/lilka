export interface SharedAgencyStep {
  id: string;
  name: string;
  order: number;
  agent?: { id: string } | null;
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
