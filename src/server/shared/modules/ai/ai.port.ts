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
import { Inject, Injectable, Optional } from '@nestjs/common';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import type { LanguageModel } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { createOllama } from 'ollama-ai-provider-v2';
import type { OAuthProviderAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-provider.adapter';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { AiModelConfig, ProviderFactory } from '@/server/shared/types/ai-provider.type';
import { CustomOpenAiCompatibleProviderFactory } from './custom-openai.port';

export const OAUTH_PROVIDER_ADAPTER = Symbol('OAUTH_PROVIDER_ADAPTER');

@Injectable()
export class AiPort {
  constructor(
    @InjectPinoLogger(AiPort.name)
    private readonly logger: PinoLogger,
    private readonly customOpenAiCompatibleProviderFactory: CustomOpenAiCompatibleProviderFactory,
    @Inject(OAUTH_PROVIDER_ADAPTER)
    @Optional()
    private readonly oauthProviderAdapter?: OAuthProviderAdapter,
  ) {}

  async getModelInstanceAsync(model: AiModelConfig): Promise<LanguageModel> {
    if (this.oauthProviderAdapter?.isOAuthProvider(model.provider.name)) {
      const instance = await this.oauthProviderAdapter.getModelInstance(model.name, model.provider.name);
      if (instance) return instance;
      throw new Error(`OAuth connection not available for ${model.provider.name}. Please reconnect your account.`);
    }
    return this.getModelInstance(model);
  }

  getModelInstance(model: AiModelConfig): LanguageModel {
    this.logger.info(`Creating model instance for ${model.name}`);

    const providerName = this.normalizeProviderName(model.provider.name);
    const factory = this.providerFactories[providerName];

    if (!factory) {
      return this.createCustomModel(model, providerName);
    }

    return factory(model.name, model.provider.apiKey, model.provider.baseUrl);
  }

  private createCustomModel(model: AiModelConfig, providerName: string): LanguageModel {
    return this.customOpenAiCompatibleProviderFactory.create({
      modelName: model.name,
      providerName,
      baseUrl: model.provider.baseUrl,
      apiKey: model.provider.apiKey,
      authFields: model.provider.authFields,
    });
  }

  private normalizeProviderName(providerName: string): string {
    return providerName.toLowerCase();
  }

  private readonly providerFactories: Record<string, ProviderFactory> = {
    [ProviderName.OPENAI]: (modelName, apiKey) => createOpenAI({ apiKey })(modelName),

    [ProviderName.ANTHROPIC]: (modelName, apiKey) => createAnthropic({ apiKey })(modelName),

    [ProviderName.GOOGLE]: (modelName, apiKey) => createGoogleGenerativeAI({ apiKey })(modelName),

    [ProviderName.TOGETHER]: (modelName, apiKey) => createTogetherAI({ apiKey })(modelName),

    [ProviderName.REPLICATE]: (modelName, apiKey) => createReplicate({ apiToken: apiKey }).languageModel(modelName),

    [ProviderName.GROQ]: (modelName, apiKey) => createGroq({ apiKey })(modelName),

    [ProviderName.MISTRAL]: (modelName, apiKey) => createMistral({ apiKey })(modelName),

    [ProviderName.COHERE]: (modelName, apiKey) => createCohere({ apiKey })(modelName),

    [ProviderName.HUGGINGFACE]: (modelName, apiKey) => createHuggingFace({ apiKey })(modelName),

    [ProviderName.OLLAMA]: (modelName, _apiKey, baseUrl) => createOllama({ baseURL: baseUrl })(modelName),

    [ProviderName.LMSTUDIO]: (modelName, apiKey, baseUrl) => createOpenAI({ apiKey, baseURL: baseUrl }).chat(modelName),

    [ProviderName.LLAMACPP]: (modelName, apiKey, baseUrl) => createOpenAI({ apiKey, baseURL: baseUrl }).chat(modelName),

    [ProviderName.VLLM]: (modelName, apiKey, baseUrl) => createOpenAI({ apiKey, baseURL: baseUrl }).chat(modelName),

    [ProviderName.GROK]: (modelName, apiKey) => createXai({ apiKey })(modelName),

    [ProviderName.DEEPSEEK]: (modelName, apiKey) => createDeepSeek({ apiKey })(modelName),

    [ProviderName.PERPLEXITY]: (modelName, apiKey) => createPerplexity({ apiKey })(modelName),

    [ProviderName.FIREWORKS]: (modelName, apiKey) => createFireworks({ apiKey })(modelName),

    [ProviderName.CEREBRAS]: (modelName, apiKey) => createCerebras({ apiKey })(modelName),

    [ProviderName.SAMBANOVA]: (modelName, apiKey, baseUrl) =>
      createOpenAICompatible({
        name: ProviderName.SAMBANOVA,
        apiKey,
        baseURL: baseUrl,
      }).chatModel(modelName),

    [ProviderName.NVIDIA_NIM]: (modelName, apiKey, baseUrl) =>
      createOpenAICompatible({
        name: ProviderName.NVIDIA_NIM,
        apiKey,
        baseURL: baseUrl,
      }).chatModel(modelName),

    [ProviderName.OPENROUTER]: (modelName, apiKey) => createOpenRouter({ apiKey })(modelName),

    [ProviderName.OPENCODE]: (modelName, apiKey, baseUrl) => createOpenAI({ apiKey, baseURL: baseUrl }).chat(modelName),

    [ProviderName.APPLE_INTELLIGENCE]: (modelName, _apiKey, baseUrl) => createOpenAI({ apiKey: 'apple-intelligence-local', baseURL: baseUrl }).chat(modelName),
  };
}
