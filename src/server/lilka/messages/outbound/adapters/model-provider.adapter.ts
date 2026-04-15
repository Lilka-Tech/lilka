import { createAnthropic } from '@ai-sdk/anthropic';
import { createCerebras } from '@ai-sdk/cerebras';
import { createCohere } from '@ai-sdk/cohere';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { createFireworks } from '@ai-sdk/fireworks';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { createHuggingFace } from '@ai-sdk/huggingface';
import { createMistral } from '@ai-sdk/mistral';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createPerplexity } from '@ai-sdk/perplexity';
import { createReplicate } from '@ai-sdk/replicate';
import { createTogetherAI } from '@ai-sdk/togetherai';
import { createXai } from '@ai-sdk/xai';
import { Injectable } from '@nestjs/common';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import type { LanguageModel } from 'ai';
import { createOllama } from 'ollama-ai-provider-v2';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';
import { ModelProviderContract } from '../../domain/contracts/model-provider.contract';
import { PinoLogger } from 'nestjs-pino';

type ModelFactory = (name: string, apiKey: string, baseUrl?: string) => LanguageModel;

@Injectable()
export class ModelProviderAdapter implements ModelProviderContract {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(ModelProviderAdapter.name);
  }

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
    [ProviderName.OLLAMA]: (name, _apiKey, baseUrl) =>
      createOllama({ baseURL: baseUrl ?? '' })(name),
    [ProviderName.LMSTUDIO]: (name, _apiKey, baseUrl) =>
      createOpenAI({ apiKey: 'lm-studio', baseURL: baseUrl ?? '' }).chat(name),
    [ProviderName.LLAMACPP]: (name, _apiKey, baseUrl) =>
      createOpenAI({ apiKey: 'llama-cpp', baseURL: baseUrl ?? '' }).chat(name),
    [ProviderName.VLLM]: (name, apiKey, baseUrl) =>
      createOpenAI({ apiKey: apiKey || 'vllm', baseURL: baseUrl ?? '' }).chat(name),
    [ProviderName.GROK]: (name, apiKey) => createXai({ apiKey })(name),
    [ProviderName.DEEPSEEK]: (name, apiKey) => createDeepSeek({ apiKey })(name),
    [ProviderName.PERPLEXITY]: (name, apiKey) => createPerplexity({ apiKey })(name),
    [ProviderName.FIREWORKS]: (name, apiKey) => createFireworks({ apiKey })(name),
    [ProviderName.CEREBRAS]: (name, apiKey) => createCerebras({ apiKey })(name),
    [ProviderName.SAMBANOVA]: (name, apiKey, baseUrl) =>
      createOpenAICompatible({
        name: 'sambanova',
        apiKey,
        baseURL: baseUrl ?? 'https://api.sambanova.ai/v1',
      }).chatModel(name),
    [ProviderName.OPENROUTER]: (name, apiKey) => createOpenRouter({ apiKey })(name),
    [ProviderName.OPENCODE]: (name, apiKey, baseUrl) =>
      createOpenAI({ apiKey, baseURL: baseUrl ?? '' }).chat(name),
  };

  public getModelInstance(model: any): LanguageModel {
    this.logger.info(`Creating model instance for ${model.name}`);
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
