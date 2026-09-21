import { Inject, Injectable, Optional } from '@nestjs/common';
import type { LanguageModel } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { OAuthProviderPort } from '@/server/shared/types/oauth-provider.port';
import type { CognitiveEngineRef } from '../../types/cognitive-policy';
import { assertModelInvocationAllowed } from './closed-model-selection';
import { assertConfiguredEngineInvocation, assertConfiguredInvocation, captureConfiguredEngine } from './cognitive-execution-policy';
import { CognitiveOperationUnsupportedError } from './cognitive-operation-error';
import { CustomOpenAiCompatibleProviderFactory } from './custom-openai.port';
import { languageModelProviderUnavailableReason } from './model-provider-capabilities';
import { providerFetch } from './provider-fetch';

export const OAUTH_PROVIDER_ADAPTER = Symbol('OAUTH_PROVIDER_ADAPTER');

@Injectable()
export class AiPort {
  constructor(
    @InjectPinoLogger(AiPort.name)
    private readonly logger: PinoLogger,
    private readonly customOpenAiCompatibleProviderFactory: CustomOpenAiCompatibleProviderFactory,
    @Inject(OAUTH_PROVIDER_ADAPTER)
    @Optional()
    private readonly oauthProviderAdapter?: OAuthProviderPort,
  ) {}

  async getModelInstanceAsync(model: AiModelConfig): Promise<LanguageModel> {
    assertModelInvocationAllowed('provider_resolution');
    const configuredEngine = captureConfiguredEngine();
    const unavailableReason = languageModelProviderUnavailableReason(model.provider.name);
    if (configuredEngine && unavailableReason)
      throw new CognitiveOperationUnsupportedError(assertConfiguredInvocation()?.operation ?? 'loop', unavailableReason, configuredEngine);
    this.assertProviderConfigured(model);
    if (this.oauthProviderAdapter?.isOAuthProvider(model.provider.name)) {
      const instance = await this.oauthProviderAdapter.getModelInstance(model.name, model.provider.name);
      if (instance) return this.protectModel(instance, configuredEngine);
      throw new Error(`OAuth connection not available for ${model.provider.name}. Please reconnect your account.`);
    }
    return this.protectModel(await this.createModelInstance(model), configuredEngine);
  }

  /** Protect cached instances too: the caller may enter a closed run after resolution. */
  private protectModel(model: LanguageModel, configuredEngine?: CognitiveEngineRef): LanguageModel {
    if (typeof model === 'string') return model;
    return new Proxy(model, {
      get(target, property) {
        const value = Reflect.get(target, property, target);
        if ((property === 'doGenerate' || property === 'doStream') && typeof value === 'function') {
          return (...args: unknown[]) => {
            assertModelInvocationAllowed('provider_generation');
            assertConfiguredEngineInvocation(configuredEngine);
            return Reflect.apply(value, target, args);
          };
        }
        return value;
      },
    });
  }

  private async createModelInstance(model: AiModelConfig): Promise<LanguageModel> {
    this.logger.info(`Creating model instance for ${model.name}`);
    this.assertProviderConfigured(model);

    const providerName = this.normalizeProviderName(model.provider.name);
    const { apiKey, baseUrl } = model.provider;
    if (providerName === ProviderName.LILKA_FREE) {
      // The umbrella model is a routing facade resolved by the cognitive model
      // router (which builds an ephemeral policy over the free pool). It has no
      // direct transport; reaching this point means it was invoked on a legacy
      // System-1-only path without a cognitive policy.
      throw new Error('O modelo "Lilka Free" só pode ser usado com o roteador cognitivo. Selecione-o em um agente que utilize política cognitiva.');
    }
    switch (providerName) {
      case ProviderName.OPENAI:
      case ProviderName.OPENCODE:
      case ProviderName.APPLE_INTELLIGENCE: {
        const { createOpenAI } = await import('@ai-sdk/openai');
        const resolvedApiKey = providerName === ProviderName.APPLE_INTELLIGENCE ? 'apple-intelligence-local' : apiKey;
        const provider = createOpenAI({ apiKey: resolvedApiKey, baseURL: baseUrl, fetch: providerFetch });
        return providerName === ProviderName.OPENAI ? provider(model.name) : provider.chat(model.name);
      }
      case ProviderName.LMSTUDIO:
      case ProviderName.LLAMACPP:
      case ProviderName.VLLM: {
        // Local OpenAI-compatible servers commonly stream chain-of-thought in
        // `delta.reasoning_content`. The official OpenAI adapter discards that
        // extension, which makes an active local generation look completely
        // idle until visible text arrives. The compatibility adapter maps it to
        // reasoning events and can request the final usage chunk.
        const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
        return createOpenAICompatible({
          name: providerName,
          apiKey: apiKey || undefined,
          baseURL: baseUrl,
          includeUsage: true,
          fetch: providerFetch,
        }).chatModel(model.name);
      }
      case ProviderName.ANTHROPIC:
        return (await import('@ai-sdk/anthropic')).createAnthropic({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.GOOGLE:
        return (await import('@ai-sdk/google')).createGoogleGenerativeAI({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.TOGETHER:
        return (await import('@ai-sdk/togetherai')).createTogetherAI({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.REPLICATE:
        return (await import('@ai-sdk/replicate')).createReplicate({ apiToken: apiKey, fetch: providerFetch }).languageModel(model.name);
      case ProviderName.GROQ:
        return (await import('@ai-sdk/groq')).createGroq({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.MISTRAL:
        return (await import('@ai-sdk/mistral')).createMistral({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.COHERE:
        return (await import('@ai-sdk/cohere')).createCohere({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.HUGGINGFACE:
        return (await import('@ai-sdk/huggingface')).createHuggingFace({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.OLLAMA:
        return (await import('ollama-ai-provider-v2')).createOllama({ baseURL: baseUrl })(model.name);
      case ProviderName.GROK:
        return (await import('@ai-sdk/xai')).createXai({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.DEEPSEEK:
        return (await import('@ai-sdk/deepseek')).createDeepSeek({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.PERPLEXITY:
        return (await import('@ai-sdk/perplexity')).createPerplexity({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.FIREWORKS:
        return (await import('@ai-sdk/fireworks')).createFireworks({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.CEREBRAS:
        return (await import('@ai-sdk/cerebras')).createCerebras({ apiKey, fetch: providerFetch })(model.name);
      case ProviderName.SAMBANOVA:
      case ProviderName.NVIDIA_NIM: {
        const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
        return createOpenAICompatible({ name: providerName, apiKey, baseURL: baseUrl, fetch: providerFetch }).chatModel(model.name);
      }
      case ProviderName.OPENROUTER:
        return (await import('@openrouter/ai-sdk-provider')).createOpenRouter({ apiKey, fetch: providerFetch })(model.name);
      default:
        return this.createCustomModel(model, providerName);
    }
  }

  private createCustomModel(model: AiModelConfig, providerName: string): Promise<LanguageModel> {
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

  private assertProviderConfigured(model: AiModelConfig): void {
    if (model.provider.configurationRequired) {
      throw new Error(`Provider ${model.provider.name} was imported without credentials. Configure its local authentication before running this model.`);
    }
  }
}
