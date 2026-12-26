import type { LanguageModel } from 'ai';

/**
 * Interface for an OAuth-based AI provider adapter.
 * Implementations live in module outbound layers; shared code references this contract.
 */
export interface OAuthProviderPort {
  getModelInstance(modelName: string, providerName: string, connectionId?: string): Promise<LanguageModel | null>;
  isOAuthProvider(providerName: string): boolean;
}
