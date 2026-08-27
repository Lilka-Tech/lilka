import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ToolRegistryContract } from '@server/lilka/tools/domain/contracts/tool-registry.contract';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { OAuthConnectionsRepository } from '@/server/lilka/oauth-connections/domain/repositories/oauth-connections.repository';
import { ConnectorEntity } from '../entities/connector.entity';
import { AsanaConnector } from '../providers/asana.connector';
import { GmailConnector } from '../providers/gmail.connector';
import { JiraConnector } from '../providers/jira.connector';
import { NotionConnector } from '../providers/notion.connector';
import { OutlookConnector } from '../providers/outlook.connector';
import { SlackConnector } from '../providers/slack.connector';
import { TeamsConnector } from '../providers/teams.connector';
import { TrelloConnector } from '../providers/trello.connector';
import { WhatsAppConnector } from '../providers/whatsapp.connector';
import { ConnectorsRepository } from '../repositories/connectors.repository';
import type { ConnectorStatus } from '../types/connector.types';
import { ConnectorRegistryService } from './connector-registry.service';

@Injectable()
export class ConnectorService implements OnModuleInit {
  private toolRegistry: ToolRegistryContract | null = null;

  constructor(
    @InjectPinoLogger(ConnectorService.name)
    private readonly logger: PinoLogger,
    private readonly repo: ConnectorsRepository,
    private readonly registry: ConnectorRegistryService,
    private readonly moduleRef: ModuleRef,
    // Inject providers directly to register them in onModuleInit
    private readonly notionConnector: NotionConnector,
    private readonly gmailConnector: GmailConnector,
    private readonly slackConnector: SlackConnector,
    private readonly whatsappConnector: WhatsAppConnector,
    private readonly outlookConnector: OutlookConnector,
    private readonly teamsConnector: TeamsConnector,
    private readonly trelloConnector: TrelloConnector,
    private readonly jiraConnector: JiraConnector,
    private readonly asanaConnector: AsanaConnector,
    private readonly oauthRepo: OAuthConnectionsRepository,
  ) {}

  async onModuleInit() {
    this.logger.info('Initializing ConnectorService and registering providers');

    // Register the providers
    this.registry.register(this.notionConnector);
    this.registry.register(this.gmailConnector);
    this.registry.register(this.slackConnector);
    this.registry.register(this.whatsappConnector);
    this.registry.register(this.outlookConnector);
    this.registry.register(this.teamsConnector);
    this.registry.register(this.trelloConnector);
    this.registry.register(this.jiraConnector);
    this.registry.register(this.asanaConnector);

    // Resolve ToolRegistryContract dynamically to avoid circular dependencies
    try {
      this.toolRegistry = this.moduleRef.get(ToolRegistryContract, { strict: false });
    } catch (err) {
      this.logger.warn(`Could not lazily resolve ToolRegistryContract: ${err}`);
    }

    // Load active connectors and register their tools
    const connectors = await this.repo.findAll();
    for (const connector of connectors) {
      if (connector.status === 'connected') {
        try {
          await this.registerToolsForConnector(connector);
        } catch (err) {
          this.logger.error(`Failed to register tools for connector ${connector.displayName} (${connector.id}): ${err}`);
        }
      }
    }
  }

  async listConnectors(): Promise<ConnectorEntity[]> {
    return this.repo.findAll();
  }

  async getConnector(id: string): Promise<ConnectorEntity | null> {
    return this.repo.findById(id);
  }

  async createConnector(data: {
    providerSlug: string;
    displayName: string;
    authMethod: 'oauth' | 'browser_session' | 'api_key';
    oauthConnectionId?: string;
    providerConfig?: Record<string, unknown>;
    accountLabel?: string;
  }): Promise<ConnectorEntity> {
    this.logger.info(`Creating connector for provider=${data.providerSlug} name=${data.displayName}`);

    const connector = await this.repo.create({
      providerSlug: data.providerSlug,
      displayName: data.displayName,
      authMethod: data.authMethod,
      status: 'connected', // start as connected
      oauthConnectionId: data.oauthConnectionId,
      providerConfig: data.providerConfig,
      accountLabel: data.accountLabel,
    });

    try {
      await this.registerToolsForConnector(connector);
    } catch (err) {
      this.logger.error(`Failed to register tools for new connector ${connector.id}: ${err}`);
    }

    return connector;
  }

  async deleteConnector(id: string): Promise<void> {
    this.logger.info(`Deleting connector id=${id}`);
    const connector = await this.repo.findById(id);
    if (!connector) return;

    // Unregister tools first
    this.unregisterToolsForConnector(connector);

    // Delete from repository
    await this.repo.delete(id);
  }

  async updateConfig(id: string, data: { providerConfig?: Record<string, unknown>; displayName?: string }): Promise<ConnectorEntity> {
    this.logger.info(`Updating config for connector id=${id}`);
    await this.repo.update(id, data);
    const updated = await this.repo.findById(id);
    if (!updated) throw new Error('Connector not found');

    // Re-register tools to reflect config updates if any
    if (updated.status === 'connected') {
      await this.registerToolsForConnector(updated);
    }

    return updated;
  }

  async testConnection(id: string): Promise<{ ok: boolean; error?: string }> {
    this.logger.info(`Testing connection for connector id=${id}`);
    const connector = await this.repo.findById(id);
    if (!connector) {
      return { ok: false, error: 'Connector não encontrado.' };
    }

    const provider = this.registry.get(connector.providerSlug);
    if (!provider) {
      return { ok: false, error: `Provider ${connector.providerSlug} não suportado.` };
    }

    try {
      const accessToken = await this.getAccessToken(connector);
      const result = await provider.testConnection(accessToken || '', connector.providerConfig);

      const newStatus: ConnectorStatus = result.ok ? 'connected' : 'error';
      if (connector.status !== newStatus) {
        await this.repo.updateStatus(connector.id, newStatus);
      }

      return result;
    } catch (err) {
      const message = err instanceof Error && err.message.trim() ? err.message : String(err);
      this.logger.error(`Error testing connection for connector ${id}: ${message}`);
      await this.repo.updateStatus(connector.id, 'error');
      return { ok: false, error: message || 'Erro desconhecido ao testar conexão.' };
    }
  }

  /** Returns executable definitions without exposing the connector credential. */
  async getToolDefinitionsForConnector(id: string) {
    const connector = await this.repo.findById(id);
    if (!connector || connector.status !== 'connected') throw new Error('Connector is unavailable or disconnected');
    const provider = this.registry.get(connector.providerSlug);
    if (!provider) throw new Error(`Provider ${connector.providerSlug} is unavailable`);
    const accessToken = await this.getAccessToken(connector);
    return provider.getToolDefinitions({ connectorId: connector.id, accessToken, providerConfig: connector.providerConfig });
  }

  private async registerToolsForConnector(connector: ConnectorEntity): Promise<void> {
    if (!this.toolRegistry) return;

    const provider = this.registry.get(connector.providerSlug);
    if (!provider) return;

    const accessToken = await this.getAccessToken(connector);
    const tools = provider.getToolDefinitions({
      connectorId: connector.id,
      accessToken,
      providerConfig: connector.providerConfig,
    });

    for (const tool of tools) {
      // Ensure the group is set to connectors
      tool.group = 'connectors';
      this.logger.info(`Registering dynamic connector tool: ${tool.name}`);
      this.toolRegistry.register(tool.name, tool);
    }
  }

  private unregisterToolsForConnector(connector: ConnectorEntity): void {
    if (!this.toolRegistry) return;

    const provider = this.registry.get(connector.providerSlug);
    if (!provider) return;

    // We can infer tool definitions by passing empty context
    const tools = provider.getToolDefinitions({ connectorId: connector.id });
    for (const tool of tools) {
      this.logger.info(`Unregistering dynamic connector tool: ${tool.name}`);
      this.toolRegistry.unregister(tool.name);
    }
  }

  private async getAccessToken(connector: ConnectorEntity): Promise<string | undefined> {
    if (connector.authMethod !== 'oauth' || !connector.oauthConnectionId) {
      return undefined;
    }

    const oauthConn = await this.oauthRepo.findById(connector.oauthConnectionId);
    return oauthConn?.accessToken;
  }
}
