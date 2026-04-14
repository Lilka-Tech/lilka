import { Injectable } from '@nestjs/common';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';

export const OPENROUTER_PROVIDER_MAP: Partial<Record<ProviderName, string>> = {
  [ProviderName.OPENAI]: 'openai',
  [ProviderName.ANTHROPIC]: 'anthropic',
  [ProviderName.GOOGLE]: 'google',
  [ProviderName.MISTRAL]: 'mistralai',
  [ProviderName.COHERE]: 'cohere',
  [ProviderName.TOGETHER]: 'together',
  [ProviderName.GROQ]: 'groq',
  [ProviderName.REPLICATE]: 'replicate',
  [ProviderName.HUGGINGFACE]: 'huggingface',
  [ProviderName.GROK]: 'x-ai',
  [ProviderName.OPENCODE]: 'opencode',
  [ProviderName.OPENROUTER]: 'openrouter',
};

@Injectable()
export class OpenRouterProviderMapHelper {
  static toOpenRouterId(providerName: string, modelName: string): string | null {
    const prefix = OPENROUTER_PROVIDER_MAP[providerName as ProviderName];
    if (!prefix) return null;
    return `${prefix}/${modelName}`;
  }
}
