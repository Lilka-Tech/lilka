import { ProviderName } from '@/server/common/enums/provider-name.enum';

export const OPENCODE_CONFIG = {
  name: ProviderName.OPENCODE,
  baseUrl: 'https://opencode.ai/zen/v1',
} as const;

export const OPENROUTER_CONFIG = {
  name: ProviderName.OPENROUTER,
  baseUrl: 'https://openrouter.ai/api/v1',
} as const;
