import { ProviderName } from '@/server/common/enums/provider-name.enum';

export const OPENCODE_CONFIG = {
  name: ProviderName.OPENCODE,
  baseUrl: 'https://opencode.ai/zen/v1',
} as const;
