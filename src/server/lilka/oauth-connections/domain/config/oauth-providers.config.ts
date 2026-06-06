export type OAuthProviderConfig = {
  name: string;
  displayName: string;
  authorizeUrl: string;
  tokenUrl: string;
  clientId: string;
  scopes: string[];
  codexBaseUrl: string;
};

export const OPENAI_OAUTH_CONFIG: OAuthProviderConfig = {
  name: 'openai-account',
  displayName: 'OpenAI (Account)',
  authorizeUrl: 'https://auth.openai.com/oauth/authorize',
  tokenUrl: 'https://auth.openai.com/oauth/token',
  clientId: 'app_EMoamEEZ73f0CkXaXp7hrann',
  scopes: ['openid', 'profile', 'email', 'offline_access', 'api.connectors.read', 'api.connectors.invoke'],
  codexBaseUrl: 'https://chatgpt.com/backend-api/codex',
};

export const OAUTH_PROVIDER_CONFIGS: Record<string, OAuthProviderConfig> = {
  openai: OPENAI_OAUTH_CONFIG,
};

export const getOAuthConfig = (provider: string): OAuthProviderConfig | undefined => OAUTH_PROVIDER_CONFIGS[provider];
