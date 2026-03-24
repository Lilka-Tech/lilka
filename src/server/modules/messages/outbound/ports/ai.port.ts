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
import { createOpencode } from 'ai-sdk-provider-opencode-sdk';
import { createOllama } from 'ollama-ai-provider-v2';
import { ProviderName } from '../../../../common/enums/provider-name.enum';
import { ModelEntity } from '../../../models/domain/entities/model.entity';

@Injectable()
export class AiPort {
  public getModelInstance(model: ModelEntity): LanguageModel {
    const providerName = model.provider?.name?.toLowerCase();
    const apiKey = model.provider?.apiKey || '';

    switch (providerName) {
      case ProviderName.OPENAI: {
        const openai = createOpenAI({ apiKey });
        return openai(model.name);
      }
      case ProviderName.ANTHROPIC: {
        const anthropic = createAnthropic({ apiKey });
        return anthropic(model.name);
      }
      case ProviderName.GOOGLE: {
        const google = createGoogleGenerativeAI({ apiKey });
        return google(model.name);
      }
      case ProviderName.TOGETHER: {
        const togetherai = createTogetherAI({ apiKey });
        return togetherai(model.name);
      }
      case ProviderName.REPLICATE: {
        const replicate = createReplicate({ apiToken: apiKey });
        return replicate.languageModel(model.name);
      }
      case ProviderName.GROQ: {
        const groq = createGroq({ apiKey });
        return groq(model.name);
      }
      case ProviderName.MISTRAL: {
        const mistral = createMistral({ apiKey });
        return mistral(model.name);
      }
      case ProviderName.COHERE: {
        const cohere = createCohere({ apiKey });
        return cohere(model.name);
      }
      case ProviderName.HUGGINGFACE: {
        const hf = createHuggingFace({ apiKey });
        return hf(model.name);
      }
      case ProviderName.OLLAMA: {
        const ollama = createOllama({
          baseURL: model.provider.baseUrl,
        });
        return ollama(model.name);
      }
      case ProviderName.OPENROUTER: {
        const openrouter = createOpenRouter({ apiKey });
        return openrouter(model.name);
      }
      case ProviderName.OPENCODE: {
        const url = new URL(model.provider.baseUrl);
        const opencode = createOpencode({
          hostname: url.hostname,
          port: Number(url.port),
        });
        return opencode(model.name);
      }
      default:
        throw new Error(`Provider ${providerName} not supported for model ${model.name}.`);
    }
  }
}
