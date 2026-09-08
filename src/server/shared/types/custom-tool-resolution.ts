export type CustomToolResolution = {
  ref?: string;
  runtimeName?: string;
  version?: string;
  digest?: string;
  available: boolean;
  status: string;
  reasonCode: string;
  reason: string;
  delivery?: 'direct' | 'discovery' | 'mcp';
};
