export interface ModelCreateData {
  providerId: string;
  name: string;
  type?: string;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
  contextWindow?: number;
}

export interface ModelUpdateData {
  name?: string;
  type?: string;
}

export interface ModelCapabilityData {
  openRouterId: string;
  inputModalities: string[];
  outputModalities: string[];
}

export interface ModelCapabilityUpdate extends ModelCapabilityData {
  id: string;
}

export interface ModelSyncSummary {
  created: number;
  removed: number;
  deduplicated: number;
}
