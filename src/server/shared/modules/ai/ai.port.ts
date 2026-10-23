import { Inject, Injectable, Optional } from '@nestjs/common';
import type { LanguageModel } from 'ai';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { OAuthProviderPort } from '@/server/shared/types/oauth-provider.port';
import { assertModelInvocationAllowed } from './closed-model-selection';
import { CustomOpenAiCompatibleProviderFactory } from './custom-openai.port';
import { providerFetch } from './provider-fetch';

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
      const instance = await this.oauthProviderAdapter.getModelInstance(model.name, model.provider.name);
      if (instance) return this.protectModel(instance);
      throw new Error(`OAuth connection not available for ${model.provider.name}. Please reconnect your account.`);
    }
    return this.protectModel(await this.createModelInstance(model));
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
          fetch: providerFetch,
        })(model.name);
      case ProviderName.GOOGLE:
        return (await import('@ai-sdk/google')).createGoogleGenerativeAI({
          apiKey,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.TOGETHER:
        return (await import('@ai-sdk/togetherai')).createTogetherAI({
          apiKey,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.REPLICATE:
        return (await import('@ai-sdk/replicate')).createReplicate({ apiToken: apiKey, fetch: providerFetch }).languageModel(model.name);
      case ProviderName.GROQ:
        return (await import('@ai-sdk/groq')).createGroq({
          apiKey,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.MISTRAL:
        return (await import('@ai-sdk/mistral')).createMistral({
          apiKey,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.COHERE:
        return (await import('@ai-sdk/cohere')).createCohere({
          apiKey,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.HUGGINGFACE:
        return (await import('@ai-sdk/huggingface')).createHuggingFace({
          apiKey,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.OLLAMA:
        return (await import('ollama-ai-provider-v2')).createOllama({
          baseURL: baseUrl,
        })(model.name);
      case ProviderName.GROK:
        return (await import('@ai-sdk/xai')).createXai({
          apiKey,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.DEEPSEEK:
        return (await import('@ai-sdk/deepseek')).createDeepSeek({
          apiKey,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.PERPLEXITY:
        return (await import('@ai-sdk/perplexity')).createPerplexity({
          apiKey,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.FIREWORKS:
        return (await import('@ai-sdk/fireworks')).createFireworks({
          apiKey,
          fetch: providerFetch,
        })(model.name);
      case ProviderName.CEREBRAS:
        return (await import('@ai-sdk/cerebras')).createCerebras({
          apiKey,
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
