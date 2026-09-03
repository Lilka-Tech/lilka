export type OAuthProviderKind = 'llm_subscription' | 'connector';
export type OAuthProviderStrategy = 'authorization_code_pkce' | 'github_copilot_cli';

export type OAuthProviderConfig = {
  name: string;
  displayName: string;
  kind: OAuthProviderKind;
  strategy: OAuthProviderStrategy;
  authorizeUrl: string;
  tokenUrl: string;
  clientId: string;
  scopes: string[];
  codexBaseUrl: string;
};

export const OPENAI_OAUTH_CONFIG: OAuthProviderConfig = {
  name: 'openai-account',
  displayName: 'OpenAI (assinatura ChatGPT)',
  kind: 'llm_subscription',
  strategy: 'authorization_code_pkce',
  authorizeUrl: 'https://auth.openai.com/oauth/authorize',
  tokenUrl: 'https://auth.openai.com/oauth/token',
  clientId: 'app_EMoamEEZ73f0CkXaXp7hrann',
  scopes: ['openid', 'profile', 'email', 'offline_access', 'api.connectors.read', 'api.connectors.invoke'],
  codexBaseUrl: 'https://chatgpt.com/backend-api/codex',
};

export const GITHUB_COPILOT_OAUTH_CONFIG: OAuthProviderConfig = {
  name: 'github-copilot-account',
  displayName: 'GitHub Copilot (assinatura)',
  kind: 'llm_subscription',
  strategy: 'github_copilot_cli',
  authorizeUrl: '',
  tokenUrl: '',
  clientId: '',
  scopes: [],
  codexBaseUrl: 'copilot://local',
};

export const GOOGLE_OAUTH_CONFIG: OAuthProviderConfig = {
  name: 'google',
  displayName: 'Google',
  kind: 'connector',
  strategy: 'authorization_code_pkce',
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  clientId: '', // Configured by user
  scopes: ['openid', 'profile', 'email', 'https://www.googleapis.com/auth/gmail.modify', 'https://www.googleapis.com/auth/gmail.send'],
  codexBaseUrl: '',
};

export const SLACK_OAUTH_CONFIG: OAuthProviderConfig = {
  name: 'slack',
  displayName: 'Slack',
  kind: 'connector',
  strategy: 'authorization_code_pkce',
  authorizeUrl: 'https://slack.com/oauth/v2/authorize',
  tokenUrl: 'https://slack.com/api/oauth.v2.access',
  clientId: '', // Configured by user
  scopes: ['channels:history', 'channels:read', 'chat:write', 'search:read', 'users:read', 'im:history', 'im:write'],
  codexBaseUrl: '',
};

export const NOTION_OAUTH_CONFIG: OAuthProviderConfig = {
  name: 'notion',
  displayName: 'Notion',
  kind: 'connector',
  strategy: 'authorization_code_pkce',
  authorizeUrl: 'https://api.notion.com/v1/oauth/authorize',
  tokenUrl: 'https://api.notion.com/v1/oauth/token',
  clientId: '', // Configured by user
  scopes: [],
  codexBaseUrl: '',
};

export const MICROSOFT_OAUTH_CONFIG: OAuthProviderConfig = {
  name: 'microsoft',
  displayName: 'Microsoft 365',
  kind: 'connector',
  strategy: 'authorization_code_pkce',
  authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
  clientId: '', // Configured by user
  scopes: ['offline_access', 'User.Read', 'Mail.ReadWrite', 'Mail.Send', 'Calendars.ReadWrite', 'Chat.ReadWrite'],
  codexBaseUrl: '',
};

export const TRELLO_OAUTH_CONFIG: OAuthProviderConfig = {
  name: 'trello',
  displayName: 'Trello',
  kind: 'connector',
  strategy: 'authorization_code_pkce',
  authorizeUrl: 'https://trello.com/1/Authorize',
  tokenUrl: '', // Trello OAuth 1.0a or Client Token flow. We will use Client Token or OAuth 2.0 via Atlassian
  clientId: '',
  scopes: ['read', 'write', 'account'],
  codexBaseUrl: '',
};

export const JIRA_OAUTH_CONFIG: OAuthProviderConfig = {
  name: 'jira',
  displayName: 'Jira',
  kind: 'connector',
  strategy: 'authorization_code_pkce',
  authorizeUrl: 'https://auth.atlassian.com/authorize',
  tokenUrl: 'https://auth.atlassian.com/oauth/token',
  clientId: '', // Configured by user
  scopes: ['offline_access', 'read:jira-work', 'write:jira-work'],
  codexBaseUrl: '',
};

export const ASANA_OAUTH_CONFIG: OAuthProviderConfig = {
  name: 'asana',
  displayName: 'Asana',
  kind: 'connector',
  strategy: 'authorization_code_pkce',
  authorizeUrl: 'https://app.asana.com/-/oauth_authorize',
  tokenUrl: 'https://app.asana.com/-/oauth_token',
  clientId: '', // Configured by user
  scopes: ['default'],
  codexBaseUrl: '',
};

export const OAUTH_PROVIDER_CONFIGS: Record<string, OAuthProviderConfig> = {
  openai: OPENAI_OAUTH_CONFIG,
  'github-copilot': GITHUB_COPILOT_OAUTH_CONFIG,
  google: GOOGLE_OAUTH_CONFIG,
  slack: SLACK_OAUTH_CONFIG,
  notion: NOTION_OAUTH_CONFIG,
  microsoft: MICROSOFT_OAUTH_CONFIG,
  trello: TRELLO_OAUTH_CONFIG,
  jira: JIRA_OAUTH_CONFIG,
  asana: ASANA_OAUTH_CONFIG,
};

export const getOAuthConfig = (provider: string): OAuthProviderConfig | undefined => OAUTH_PROVIDER_CONFIGS[provider];

export const isLlmSubscriptionOAuthProvider = (config: OAuthProviderConfig): boolean => config.kind === 'llm_subscription';

export const listLlmSubscriptionOAuthProviders = (): OAuthProviderConfig[] => Object.values(OAUTH_PROVIDER_CONFIGS).filter(isLlmSubscriptionOAuthProvider);
