/**
 * Local read-only projection of a Model used by the messages module.
 * Covers only the fields consumed inside messages/.
 *
 * The `provider` shape matches what `AiPort.getModelInstance` expects —
 * duck-typed structurally so we don't import ProviderEntity here.
 */
export interface ModelSnapshot {
  id: string;
  name: string;
  inputModalities?: string[];
  provider?: {
    name?: string;
    apiKey?: string;
    baseUrl?: string;
  };
}
