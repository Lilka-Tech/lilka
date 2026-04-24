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
import { PinoLogger } from 'nestjs-pino';
import { createOllama } from 'ollama-ai-provider-v2';
import { ProviderName } from '@/server/shared/enums/provider-name.enum';

@Injectable()
export class AiPort {
  constructor(private readonly logger: PinoLogger) {}

  getModelInstance(model: {
    name: string;
    provider?: {
      name?: string;
      apiKey?: string;
      baseUrl?: string;
      authFields?: ProviderAuthField[];
    };
  }): LanguageModel {
    this.logger.info(`Creating model instance for ${model.name}`);

    const providerName = model.provider?.name?.toLowerCase() ?? '';
    const apiKey = model.provider?.apiKey || '';
    const baseUrl = model.provider?.baseUrl || '';
    const authFields = model.provider?.authFields ?? [];

    const factory = this.factoryMap[providerName];

    if (!factory) {
      if (!baseUrl) {
        throw new Error(`Provider ${providerName} not supported for model ${model.name}.`);
      }

      return this.createCustomOpenAICompatibleModel(model.name, providerName, baseUrl, apiKey, authFields);
    }

    return factory(model.name, apiKey, baseUrl);
  }

  private readonly factoryMap: Record<string, (name: string, apiKey: string, baseUrl: string) => LanguageModel> = {
    [ProviderName.OPENAI]: (name, apiKey) => createOpenAI({ apiKey })(name),
    [ProviderName.ANTHROPIC]: (name, apiKey) => createAnthropic({ apiKey })(name),
    [ProviderName.GOOGLE]: (name, apiKey) => createGoogleGenerativeAI({ apiKey })(name),
    [ProviderName.TOGETHER]: (name, apiKey) => createTogetherAI({ apiKey })(name),
    [ProviderName.REPLICATE]: (name, apiKey) => createReplicate({ apiToken: apiKey }).languageModel(name),
    [ProviderName.GROQ]: (name, apiKey) => createGroq({ apiKey })(name),
    [ProviderName.MISTRAL]: (name, apiKey) => createMistral({ apiKey })(name),
    [ProviderName.COHERE]: (name, apiKey) => createCohere({ apiKey })(name),
    [ProviderName.HUGGINGFACE]: (name, apiKey) => createHuggingFace({ apiKey })(name),
    [ProviderName.OLLAMA]: (name, _apiKey, baseUrl) => createOllama({ baseURL: baseUrl })(name),
    [ProviderName.LMSTUDIO]: (name, apiKey, baseUrl) => createOpenAI({ apiKey, baseURL: baseUrl }).chat(name),
    [ProviderName.LLAMACPP]: (name, apiKey, baseUrl) => createOpenAI({ apiKey, baseURL: baseUrl }).chat(name),
    [ProviderName.VLLM]: (name, apiKey, baseUrl) => createOpenAI({ apiKey, baseURL: baseUrl }).chat(name),
    [ProviderName.GROK]: (name, apiKey) => createXai({ apiKey })(name),
    [ProviderName.DEEPSEEK]: (name, apiKey) => createDeepSeek({ apiKey })(name),
    [ProviderName.PERPLEXITY]: (name, apiKey) => createPerplexity({ apiKey })(name),
    [ProviderName.FIREWORKS]: (name, apiKey) => createFireworks({ apiKey })(name),
    [ProviderName.CEREBRAS]: (name, apiKey) => createCerebras({ apiKey })(name),
    [ProviderName.SAMBANOVA]: (name, apiKey, baseUrl) => createOpenAICompatible({ name: 'sambanova', apiKey, baseURL: baseUrl }).chatModel(name),
    [ProviderName.OPENROUTER]: (name, apiKey) => createOpenRouter({ apiKey })(name),
    [ProviderName.OPENCODE]: (name, apiKey, baseUrl) => createOpenAI({ apiKey, baseURL: baseUrl }).chat(name),
  };

  private createCustomOpenAICompatibleModel(
    name: string,
    providerName: string,
    baseUrl: string,
    apiKey: string,
    authFields: ProviderAuthField[],
  ): LanguageModel {
    const auth = this.buildCustomAuth(authFields, apiKey);
    return createOpenAICompatible({
      name: providerName || 'custom',
      baseURL: baseUrl,
      apiKey: auth.useDefaultApiKey ? apiKey : undefined,
      headers: auth.headers,
      queryParams: auth.queryParams,
      transformRequestBody: (body) => ({ ...body, ...auth.bodyFields }),
    }).chatModel(name);
  }

  private buildCustomAuth(authFields: ProviderAuthField[], apiKey: string): CustomProviderAuth {
    if (authFields.length === 0) {
      return { headers: {}, queryParams: {}, bodyFields: {}, useDefaultApiKey: Boolean(apiKey) };
    }

    const headers: Record<string, string> = {};
    const queryParams: Record<string, string> = {};
    const bodyFields: Record<string, string> = {};

    for (const field of authFields) {
      const value = `${field.prefix ?? ''}${field.value}`;
      if (field.target === 'header') headers[field.name] = value;
      if (field.target === 'query') queryParams[field.name] = value;
      if (field.target === 'body') bodyFields[field.name] = value;
    }

    return { headers, queryParams, bodyFields, useDefaultApiKey: false };
  }
}

type ProviderAuthField = {
  target: 'header' | 'query' | 'body';
  name: string;
  value: string;
  prefix?: string;
};

type CustomProviderAuth = {
  headers: Record<string, string>;
  queryParams: Record<string, string>;
  bodyFields: Record<string, string>;
  useDefaultApiKey: boolean;
};
