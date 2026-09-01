import { Injectable } from '@nestjs/common';
import type { LanguageModel } from 'ai';
import { AuthFieldTarget } from '../../enums/auth/auth-field-target.enum';
import { CustomProviderAuth, ProviderAuthField } from '../../types/ai-provider.type';
import { providerFetch } from './provider-fetch';

@Injectable()
export class CustomOpenAiCompatibleProviderFactory {
  async create(params: { modelName: string; providerName: string; baseUrl: string; apiKey: string; authFields: ProviderAuthField[] }): Promise<LanguageModel> {
    const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
    const auth = this.buildAuth(params.authFields, params.apiKey);

    return createOpenAICompatible({
      name: params.providerName,
      baseURL: params.baseUrl,
      apiKey: auth.useDefaultApiKey ? params.apiKey : undefined,
      headers: auth.headers,
      queryParams: auth.queryParams,
      fetch: providerFetch,
      transformRequestBody: (body) => ({
        ...body,
        ...auth.bodyFields,
      }),
    }).chatModel(params.modelName);
  }

  private buildAuth(authFields: ProviderAuthField[], apiKey: string): CustomProviderAuth {
    const auth = this.createEmptyAuth(authFields.length === 0 && Boolean(apiKey));

    for (const field of authFields) {
      this.applyAuthField(auth, field);
    }

    return auth;
  }

  private createEmptyAuth(useDefaultApiKey: boolean): CustomProviderAuth {
    return {
      headers: {},
      queryParams: {},
      bodyFields: {},
      useDefaultApiKey,
    };
  }

  private applyAuthField(auth: CustomProviderAuth, field: ProviderAuthField): void {
    const target = this.getAuthTarget(auth, field.target);

    target[field.name] = `${field.prefix ?? ''}${field.value}`;
  }

  private getAuthTarget(auth: CustomProviderAuth, target: AuthFieldTarget): Record<string, string> {
    return {
      [AuthFieldTarget.HEADER]: auth.headers,
      [AuthFieldTarget.QUERY]: auth.queryParams,
      [AuthFieldTarget.BODY]: auth.bodyFields,
    }[target];
  }
}
