export type ConnectorAuthMethod = 'oauth' | 'browser_session' | 'api_key';
export type ConnectorCategory = 'communication' | 'project_management' | 'docs' | 'email' | 'other';
export type ConnectorStatus = 'connected' | 'disconnected' | 'expired' | 'error';

export type ConnectorToolContext = {
  connectorId: string;
  accessToken?: string;
  providerConfig?: Record<string, unknown>;
};
