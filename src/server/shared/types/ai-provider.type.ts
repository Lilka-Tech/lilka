import { LanguageModel } from 'ai';
import { AuthFieldTarget } from '../enums/auth/auth-field-target.enum';

export type ProviderAuthField = {
  target: AuthFieldTarget;
  name: string;
  value: string;
  prefix?: string;
};

export type CustomProviderAuth = {
  headers: Record<string, string>;
  queryParams: Record<string, string>;
  bodyFields: Record<string, string>;
  useDefaultApiKey: boolean;
};

export type AiModelConfig = {
  name: string;
  provider: {
    name: string;
    apiKey: string;
    baseUrl: string;
    authFields: ProviderAuthField[];
  };
};

export type ProviderFactory = (
  modelName: string,
  apiKey: string,
  baseUrl: string,
) => LanguageModel;