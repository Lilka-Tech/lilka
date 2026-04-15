export type ModelCreatePayload = {
  providerId: string;
  name: string;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
  contextWindow?: number;
};
