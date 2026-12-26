import { Inject, Injectable, Optional } from '@nestjs/common';
import type { experimental_generateVideo, ImageModel, LanguageModel, SpeechModel, TranscriptionModel } from 'ai';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { OAuthProviderPort } from '@/server/shared/types/oauth-provider.port';
import { assertModelInvocationAllowed } from './closed-model-selection';
import { CustomOpenAiCompatibleProviderFactory } from './custom-openai.port';
import { providerFetch } from './provider-fetch';

export type AiVideoModel = Parameters<typeof experimental_generateVideo>[0]['model'];

export const OAUTH_PROVIDER_ADAPTER = Symbol('OAUTH_PROVIDER_ADAPTER');
export const ROUTER_MODEL_RESOLVER = Symbol('ROUTER_MODEL_RESOLVER');
export interface RouterModelResolver {
  resolve(model: AiModelConfig, getModel: (model: AiModelConfig) => Promise<LanguageModel>): Promise<LanguageModel>;
}

@Injectable()
export class AiPort {
  constructor(
    @InjectPinoLogger(AiPort.name)
    private readonly logger: PinoLogger,
    @Inject(CustomOpenAiCompatibleProviderFactory)
    private readonly customOpenAiCompatibleProviderFactory: CustomOpenAiCompatibleProviderFactory,
    @Inject(OAUTH_PROVIDER_ADAPTER)
    @Optional()
    private readonly oauthProviderAdapter?: OAuthProviderPort,
    @Inject(ROUTER_MODEL_RESOLVER)
    @Optional()
    private readonly routerModelResolver?: RouterModelResolver,
  ) {}

  async getModelInstanceAsync(model: AiModelConfig): Promise<LanguageModel> {
    assertModelInvocationAllowed('provider_resolution');
    if (model.provider.name === 'custom-models') {
      if (!this.routerModelResolver) throw new Error('Modelos personalizados devem ser executados por um agente para resolver sua sequência.');
      return this.protectModel(await this.routerModelResolver.resolve(model, (concrete) => this.getModelInstanceAsync(concrete)));
    }
    this.assertProviderConfigured(model);
    if (this.oauthProviderAdapter?.isOAuthProvider(model.provider.name)) {
      const instance = await this.oauthProviderAdapter.getModelInstance(model.name, model.provider.name, model.provider.credentialId);
      if (instance) return this.protectModel(instance);
      throw new Error(`OAuth connection not available for ${model.provider.name}. Please reconnect your account.`);
    }
    return this.protectModel(await this.createModelInstance(model));
  }

  /**
   * Resolves an AI SDK v6 `ImageModel` when the provider exposes a dedicated
   * image endpoint. Returns `null` for chat-multimodal image models (such as
   * `gemini-*-image*`) so the caller can invoke `generateText` with image output.
   */
  async getImageModelInstanceAsync(model: AiModelConfig): Promise<ImageModel | null> {
    assertModelInvocationAllowed('provider_resolution');
    this.assertProviderConfigured(model);

    const providerName = this.normalizeProviderName(model.provider.name);
    const { apiKey, baseUrl } = model.provider;
    const lowerName = model.name.toLowerCase();

    // Chat-multimodal image generators return image files via `generateText` instead of `/images/generations`.
    if (lowerName.includes('gemini') && lowerName.includes('image')) {
      return null;
    }

    switch (providerName) {
      case ProviderName.OPENAI: {
        const { createOpenAI } = await import('@ai-sdk/openai');
        return createOpenAI({ apiKey, baseURL: baseUrl, fetch: providerFetch }).image(model.name);
      }
      case ProviderName.GOOGLE: {
        const { createGoogleGenerativeAI } = await import('@ai-sdk/google');
        return createGoogleGenerativeAI({ apiKey, fetch: providerFetch }).image(model.name);
      }
      case ProviderName.GROK: {
        const { createXai } = await import('@ai-sdk/xai');
        return createXai({ apiKey, fetch: providerFetch }).image(model.name);
      }
      case ProviderName.REPLICATE: {
        const { createReplicate } = await import('@ai-sdk/replicate');
        return createReplicate({ apiToken: apiKey, fetch: providerFetch }).image(model.name);
      }
      case ProviderName.TOGETHER: {
        const { createTogetherAI } = await import('@ai-sdk/togetherai');
        return createTogetherAI({ apiKey, fetch: providerFetch }).image(model.name);
      }
      case ProviderName.FIREWORKS: {
        const { createFireworks } = await import('@ai-sdk/fireworks');
        return createFireworks({ apiKey, fetch: providerFetch }).image(model.name);
      }
      case ProviderName.HUGGINGFACE: {
        // `@ai-sdk/huggingface` Responses API throws `NoSuchModelError` on `.imageModel()`;
        // DotAgentsImageClient routes Hugging Face image generation through the HF Inference Router HTTP endpoint.
        return null;
      }
      case ProviderName.OPENROUTER: {
        // OpenRouter routes image-capable chat models through chat completions with `modalities: ['image', 'text']`.
        return null;
      }
      default: {
        if (!baseUrl) return null;
        const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
        return createOpenAICompatible({
          name: providerName,
          apiKey: apiKey || undefined,
          baseURL: baseUrl,
          fetch: providerFetch,
        }).imageModel(model.name);
      }
    }
  }

  /**
   * Resolves an AI SDK v6 `SpeechModel` when natively supported by the provider SDK.
   * Returns `null` when the caller should fall back to OpenAI-compatible `/audio/speech` or Gemini TTS.
   */
  async getSpeechModelInstanceAsync(model: AiModelConfig): Promise<SpeechModel | null> {
    assertModelInvocationAllowed('provider_resolution');
    this.assertProviderConfigured(model);

    const providerName = this.normalizeProviderName(model.provider.name);
    const { apiKey, baseUrl } = model.provider;
    if (providerName === ProviderName.OPENAI) {
      const { createOpenAI } = await import('@ai-sdk/openai');
      return createOpenAI({ apiKey, baseURL: baseUrl, fetch: providerFetch }).speech(model.name);
    }
    return null;
  }

  /**
   * Resolves an AI SDK v6 `VideoModel` (Google Veo, xAI, Replicate).
   * Returns `null` when the provider needs a direct HTTP fallback.
   */
  async getVideoModelInstanceAsync(model: AiModelConfig): Promise<AiVideoModel | null> {
    assertModelInvocationAllowed('provider_resolution');
    this.assertProviderConfigured(model);

    const providerName = this.normalizeProviderName(model.provider.name);
    const { apiKey } = model.provider;
    switch (providerName) {
      case ProviderName.GOOGLE: {
        const { createGoogleGenerativeAI } = await import('@ai-sdk/google');
        return createGoogleGenerativeAI({ apiKey, fetch: providerFetch }).video(model.name);
      }
      case ProviderName.GROK: {
        const { createXai } = await import('@ai-sdk/xai');
        return createXai({ apiKey, fetch: providerFetch }).video(model.name);
      }
      case ProviderName.REPLICATE: {
        const { createReplicate } = await import('@ai-sdk/replicate');
        return createReplicate({ apiToken: apiKey, fetch: providerFetch }).video(model.name);
      }
      default:
        return null;
    }
  }

  /**
   * Resolves an AI SDK v6 `TranscriptionModel` (OpenAI, Groq).
   */
  async getTranscriptionModelInstanceAsync(model: AiModelConfig): Promise<TranscriptionModel | null> {
    assertModelInvocationAllowed('provider_resolution');
    this.assertProviderConfigured(model);

    const providerName = this.normalizeProviderName(model.provider.name);
    const { apiKey, baseUrl } = model.provider;
    if (providerName === ProviderName.OPENAI) {
      const { createOpenAI } = await import('@ai-sdk/openai');
      return createOpenAI({ apiKey, baseURL: baseUrl, fetch: providerFetch }).transcription(model.name);
    }
    if (providerName === ProviderName.GROQ) {
      const { createGroq } = await import('@ai-sdk/groq');
      return createGroq({ apiKey, fetch: providerFetch }).transcription(model.name);
    }
    return null;
  }

  /** Protect cached instances too: the caller may enter a closed run after resolution. */
  private protectModel(model: LanguageModel): LanguageModel {
    if (typeof model === 'string') return model;
    return new Proxy(model, {
      get(target, property) {
        const value = Reflect.get(target, property, target);
        if ((property === 'doGenerate' || property === 'doStream') && typeof value === 'function') {
          return (...args: unknown[]) => {
            assertModelInvocationAllowed('provider_generation');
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
    const normalizedBaseUrl = baseUrl?.trim();
    const baseUrlOption = normalizedBaseUrl ? { baseURL: normalizedBaseUrl } : {};
    if (providerName === ProviderName.LILKA_FREE) {
      // The facade expands into concrete engines at the Agent execution boundary.
      // It has no direct transport and must never reach an SDK provider factory.
      throw new Error('Lilka Free é um provedor automático. Execute-o por um agente para resolver os recursos gratuitos disponíveis.');
    }
    switch (providerName) {
      case ProviderName.OPENAI:
      case ProviderName.OPENCODE: {
        const { createOpenAI } = await import('@ai-sdk/openai');
        const provider = createOpenAI({
          apiKey,
          baseURL: baseUrl,
          fetch: providerFetch,
        });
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
        return (await import('@ai-sdk/anthropic')).createAnthropic({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.GOOGLE:
        return (await import('@ai-sdk/google')).createGoogleGenerativeAI({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.TOGETHER:
        return (await import('@ai-sdk/togetherai')).createTogetherAI({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.REPLICATE:
        return (await import('@ai-sdk/replicate')).createReplicate({ apiToken: apiKey, ...baseUrlOption, fetch: providerFetch }).languageModel(model.name);
      case ProviderName.GROQ:
        return (await import('@ai-sdk/groq')).createGroq({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.MISTRAL:
        return (await import('@ai-sdk/mistral')).createMistral({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.COHERE:
        return (await import('@ai-sdk/cohere')).createCohere({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.HUGGINGFACE: {
        const hfBaseUrl = normalizedBaseUrl && !/^https:\/\/api-inference\.huggingface\.co\/?$/i.test(normalizedBaseUrl) ? { baseURL: normalizedBaseUrl } : {};
        return (await import('@ai-sdk/huggingface')).createHuggingFace({
          apiKey,
          ...hfBaseUrl,
          fetch: providerFetch,
        })(model.name);
      }
      case ProviderName.OLLAMA:
        return (await import('ollama-ai-provider-v2')).createOllama({
          baseURL: baseUrl,
        })(model.name);
      case ProviderName.GROK:
        return (await import('@ai-sdk/xai')).createXai({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.DEEPSEEK:
        return (await import('@ai-sdk/deepseek')).createDeepSeek({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.PERPLEXITY:
        return (await import('@ai-sdk/perplexity')).createPerplexity({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.FIREWORKS:
        return (await import('@ai-sdk/fireworks')).createFireworks({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.CEREBRAS:
        return (await import('@ai-sdk/cerebras')).createCerebras({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.SAMBANOVA:
      case ProviderName.NVIDIA_NIM: {
        const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
        return createOpenAICompatible({
          name: providerName,
          apiKey,
          baseURL: baseUrl,
          fetch: providerFetch,
        }).chatModel(model.name);
      }
      case ProviderName.OPENROUTER:
        return (await import('@openrouter/ai-sdk-provider')).createOpenRouter({
          apiKey,
          ...baseUrlOption,
          fetch: providerFetch,
        })(model.name);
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
