import { anthropic } from '@ai-sdk/anthropic';
import { google } from '@ai-sdk/google';
import { openai } from '@ai-sdk/openai';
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
    const apiKey = model.provider.apiKey;

    switch (providerName) {
      case ProviderName.OPENAI:
        process.env.OPENAI_API_KEY = apiKey;
        return openai(model.name);
      case ProviderName.ANTHROPIC:
        process.env.ANTHROPIC_API_KEY = apiKey;
        return anthropic(model.name);
      case ProviderName.GOOGLE:
        process.env.GOOGLE_API_KEY = apiKey;
        return google(model.name);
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
