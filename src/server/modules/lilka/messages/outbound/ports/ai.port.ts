import { createAnthropic } from '@ai-sdk/anthropic';
import { createCohere } from '@ai-sdk/cohere';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { createHuggingFace } from '@ai-sdk/huggingface';
import { createMistral } from '@ai-sdk/mistral';
import { createOpenAI } from '@ai-sdk/openai';
import { createReplicate } from '@ai-sdk/replicate';
import { createTogetherAI } from '@ai-sdk/togetherai';
import { Injectable } from '@nestjs/common';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import type { LanguageModel } from 'ai';
import { createOllama } from 'ollama-ai-provider-v2';
import { ProviderName } from '@/server/shared/common/enums/provider-name.enum';
import { ModelEntity } from '../../../models/domain/entities/model.entity';

type ModelFactory = (name: string, apiKey: string, baseUrl?: string) => LanguageModel;

@Injectable()
export class AiPort {
  private readonly factoryMap: Record<string, ModelFactory> = {
    [ProviderName.OPENAI]: (name, apiKey) => createOpenAI({ apiKey })(name),
    [ProviderName.ANTHROPIC]: (name, apiKey) => createAnthropic({ apiKey })(name),
    [ProviderName.GOOGLE]: (name, apiKey) => createGoogleGenerativeAI({ apiKey })(name),
    [ProviderName.TOGETHER]: (name, apiKey) => createTogetherAI({ apiKey })(name),
    [ProviderName.REPLICATE]: (name, apiKey) =>
      createReplicate({ apiToken: apiKey }).languageModel(name),
    [ProviderName.GROQ]: (name, apiKey) => createGroq({ apiKey })(name),
    [ProviderName.MISTRAL]: (name, apiKey) => createMistral({ apiKey })(name),
    [ProviderName.COHERE]: (name, apiKey) => createCohere({ apiKey })(name),
    [ProviderName.HUGGINGFACE]: (name, apiKey) => createHuggingFace({ apiKey })(name),
    [ProviderName.OLLAMA]: (name, _apiKey, baseUrl) => createOllama({ baseURL: baseUrl! })(name),
    [ProviderName.LMSTUDIO]: (name, _apiKey, baseUrl) =>
      createOpenAI({ apiKey: 'lm-studio', baseURL: baseUrl! }).chat(name),
    [ProviderName.OPENROUTER]: (name, apiKey) => createOpenRouter({ apiKey })(name),
    [ProviderName.OPENCODE]: (name, apiKey, baseUrl) =>
      createOpenAI({ apiKey, baseURL: baseUrl! }).chat(name),
  };

  public getModelInstance(model: ModelEntity): LanguageModel {
    const providerName = model.provider?.name?.toLowerCase();
    const apiKey = model.provider?.apiKey || '';
    const baseUrl = model.provider?.baseUrl;

    const factory = this.factoryMap[providerName ?? ''];
    if (!factory) {
      throw new Error(`Provider ${providerName} not supported for model ${model.name}.`);
    }

    return factory(model.name, apiKey, baseUrl);
  }
}
