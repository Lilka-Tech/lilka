import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

const OPENROUTER_SUPPORTED_PROVIDERS = new Set<ProviderName>([
  ProviderName.OPENAI,
  ProviderName.ANTHROPIC,
  ProviderName.GOOGLE,
  ProviderName.MISTRAL,
  ProviderName.COHERE,
  ProviderName.TOGETHER,
  ProviderName.GROQ,
  ProviderName.REPLICATE,
  ProviderName.HUGGINGFACE,
  ProviderName.GROK,
  ProviderName.OPENCODE,
  ProviderName.OPENROUTER,
]);

const OPENROUTER_PROVIDER_SLUG_OVERRIDES: Partial<Record<ProviderName, string>> = {
  [ProviderName.MISTRAL]: 'mistralai',
  [ProviderName.GROK]: 'x-ai',
};

export class OpenRouterProviderMap {
  static toId(providerName: string, modelName: string): string | null {
    if (!OpenRouterProviderMap.isProviderName(providerName) || !OPENROUTER_SUPPORTED_PROVIDERS.has(providerName)) return null;
    const prefix = OPENROUTER_PROVIDER_SLUG_OVERRIDES[providerName] ?? providerName;
    if (!prefix) return null;
    return `${prefix}/${modelName}`;
  }

  private static isProviderName(providerName: string): providerName is ProviderName {
    return Object.values(ProviderName).includes(providerName as ProviderName);
  }
}
