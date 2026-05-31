import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ConnectMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/connect-mcp.use-case';
import { CreateMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/create-mcp.use-case';
import { DisconnectMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/disconnect-mcp.use-case';
import { McpRepository } from '@/server/lilka/mcps/domain/repositories/mcp.repository';
import { McpConnectionContract } from '@/server/lilka/mcps/domain/contracts/mcp-connection.contract';
import type { McpTool } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import type { UUID } from '@/server/shared/types/uuid';
import {
  DEFAULT_EXTERNAL_MCP_PROVIDER_ID,
  EXTERNAL_MCP_PROVIDERS,
  type ExternalMcpProviderDefinition,
  type ExternalMcpProviderId,
} from '../../outbound/config/external-mcp-providers.config';
import type { ExternalMcpStrategyConfig } from '../types/external-mcp-strategy-config.type';

@Injectable()
export class ExternalMcpMemoryProvisioningService {
  constructor(
    @InjectPinoLogger(ExternalMcpMemoryProvisioningService.name)
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
    @Inject(McpConnectionContract) private readonly mcpConnection: McpConnectionContract,
    private readonly createMcpUseCase: CreateMcpUseCase,
    private readonly connectMcpUseCase: ConnectMcpUseCase,
    private readonly disconnectMcpUseCase: DisconnectMcpUseCase,
  ) {}

  async provision(config: ExternalMcpStrategyConfig | null | undefined): Promise<ExternalMcpStrategyConfig> {
    const provider = this.resolveProvider(config);
    const mcp = await this.ensureMcp(provider, config?.mcpId ?? null);
    const connected = await this.connectIfNeeded(mcp.id);
    const tools = connected.tools ?? [];
    const searchToolName = this.resolveToolName(mcp.name, tools, provider.searchSourceToolName, config?.searchToolName);
    const readToolName = provider.readSourceToolName
      ? this.resolveToolName(mcp.name, tools, provider.readSourceToolName, config?.readToolName)
      : (config?.readToolName ?? null);

    if (!searchToolName) {
      throw new BadRequestException(
        `MemPalace MCP connected but tool "${provider.searchSourceToolName}" was not discovered. Run mempalace setup if this is the first install.`,
      );
    }

    this.logger.info({ mcpId: mcp.id, searchToolName }, 'External MCP memory provider provisioned');

    return {
      provider: provider.id,
      mcpId: mcp.id,
      mcpName: mcp.name,
      searchToolName,
      readToolName,
      searchSourceToolName: provider.searchSourceToolName,
      readSourceToolName: provider.readSourceToolName ?? null,
      searchLimit: config?.searchLimit ?? 5,
    };
  }

  async disconnectConfiguredMcp(config: ExternalMcpStrategyConfig | null | undefined): Promise<void> {
    const mcpId = config?.mcpId;
    if (!mcpId || !this.mcpConnection.isConnected(mcpId as UUID)) return;
    await this.disconnectMcpUseCase.execute(mcpId as UUID);
  }

  private resolveProvider(config: ExternalMcpStrategyConfig | null | undefined): ExternalMcpProviderDefinition {
    const providerId = (config?.provider ?? DEFAULT_EXTERNAL_MCP_PROVIDER_ID) as ExternalMcpProviderId;
    const provider = EXTERNAL_MCP_PROVIDERS[providerId];
    if (!provider) {
      throw new BadRequestException(`Unsupported external MCP memory provider: ${providerId}`);
    }
    return provider;
  }

  private async ensureMcp(provider: ExternalMcpProviderDefinition, existingMcpId: string | null) {
    if (existingMcpId) {
      try {
        return await this.mcpRepository.findById(existingMcpId as UUID);
      } catch {
        this.logger.warn({ mcpId: existingMcpId }, 'Configured external MCP not found, creating a new MemPalace server');
      }
    }

    const mcps = await this.mcpRepository.findAll();
    const byName = mcps.find((mcp) => mcp.name === provider.mcpName);
    if (byName) return byName;

    return this.createMcpUseCase.execute({
      name: provider.mcpName,
      transport: provider.transport,
      command: provider.command,
      args: provider.args,
    });
  }

  private async connectIfNeeded(mcpId: UUID) {
    if (this.mcpConnection.isConnected(mcpId)) {
      return this.mcpRepository.findById(mcpId);
    }
    return this.connectMcpUseCase.execute(mcpId);
  }

  private resolveToolName(
    mcpName: string,
    tools: McpTool[],
    sourceToolName: string,
    configuredToolName?: string | null,
  ): string | null {
    if (configuredToolName && tools.some((tool) => tool.name === configuredToolName)) {
      return configuredToolName;
    }

    const normalizedPrefix = this.normalizeMcpName(mcpName);
    const expectedName = `${normalizedPrefix}_${sourceToolName}`;
    const exact = tools.find((tool) => tool.name === expectedName || tool.sourceName === sourceToolName);
    return exact?.name ?? null;
  }

  private normalizeMcpName(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '_');
  }
}
