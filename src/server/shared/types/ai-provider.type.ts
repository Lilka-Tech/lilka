import type { AuthFieldTarget } from '../enums/auth/auth-field-target.enum';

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
  id?: string;
  name: string;
  provider: {
    name: string;
    apiKey: string;
    baseUrl: string;
    authFields: ProviderAuthField[];
    configurationRequired?: boolean;
    credentialId?: string;
  };
};
