import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import type { ConnectorAuthMethod, ConnectorCategory } from '../types/connector.types';

export type ConnectorProviderMeta = {
  slug: string;
  displayName: string;
  icon: string;
  category: ConnectorCategory;
  authMethods: ConnectorAuthMethod[];
  description: string;
};

export abstract class ConnectorProviderContract {
  abstract readonly meta: ConnectorProviderMeta;
  abstract getToolDefinitions(context: { connectorId: string; accessToken?: string; providerConfig?: Record<string, unknown> | null }): ToolDefinition[];
  abstract testConnection(accessToken: string, config?: Record<string, unknown>): Promise<{ ok: boolean; error?: string }>;
}
