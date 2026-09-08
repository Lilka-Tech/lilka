import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { In, QueryDeepPartialEntity, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import type { McpDiscoveredTool } from '../contracts/mcp-connection.contract';
import { McpEntity, type McpTool } from '../entities/mcp.entity';

@Injectable()
export class McpToolRepository {
  constructor(
    @InjectRepository(McpEntity)
    private readonly repository: Repository<McpEntity>,
    @InjectPinoLogger(McpToolRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findByMcpNames(mcpNames: string[]): Promise<McpTool[]> {
    this.logger.info({ count: mcpNames.length }, 'Querying MCP tools by server names');

    if (mcpNames.length === 0) {
      return [];
    }

    const mcps = await this.repository.find({ where: { name: In(mcpNames) } });
    const filtered = mcps.filter((mcp) => mcpNames.includes(mcp.name)).flatMap((mcp) => mcp.tools ?? []);

    this.logger.info({ count: filtered.length }, 'MCP tools queried by server names');

    return filtered;
  }

  async findByName(name: string, mcpId?: string): Promise<McpTool | null> {
    this.logger.info({ name }, 'Querying MCP tool by name');

    const mcps = await this.repository.find(mcpId ? { where: { id: mcpId as UUID } } : undefined);
    const tool =
      mcps
        .filter((mcp) => !mcpId || mcp.id === mcpId)
        .flatMap((mcp) => mcp.tools ?? [])
        .find((item) => item.name === name && (!mcpId || item.mcpId === mcpId)) ?? null;

    this.logger.info({ name, found: Boolean(tool) }, 'MCP tool query completed');

    return tool;
  }

  async replaceForMcp(mcp: McpEntity, discoveredTools: McpDiscoveredTool[]): Promise<McpTool[]> {
    this.logger.info({ mcpId: mcp.id, count: discoveredTools.length }, 'Replacing MCP tools');

    if (discoveredTools.length === 0) {
      await this.repository.update(mcp.id, { tools: [] } as QueryDeepPartialEntity<McpEntity>);
      this.logger.info({ mcpId: mcp.id }, 'No MCP tools to persist');
      return [];
    }

    const tools = discoveredTools.map((discovered) => this.toEntity(mcp, discovered));
    await this.repository.update(mcp.id, { tools } as QueryDeepPartialEntity<McpEntity>);

    this.logger.info({ mcpId: mcp.id, count: tools.length }, 'MCP tools replaced');

    return tools;
  }

  async deleteByMcpId(mcpId: UUID): Promise<void> {
    this.logger.info({ mcpId }, 'Deleting MCP tools');

    await this.repository.update(mcpId, { tools: [] } as QueryDeepPartialEntity<McpEntity>);

    this.logger.info({ mcpId }, 'MCP tools deleted');
  }

  async deleteByMcpIds(mcpIds: UUID[]): Promise<void> {
    if (mcpIds.length === 0) return;

    this.logger.info({ count: mcpIds.length }, 'Deleting MCP tools for multiple servers');

    await this.repository.update({ id: In(mcpIds) }, { tools: [] } as QueryDeepPartialEntity<McpEntity>);

    this.logger.info({ count: mcpIds.length }, 'MCP tools deleted for multiple servers');
  }

  private normalizeMcpName(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '_');
  }

  private toEntity(mcp: McpEntity, discovered: McpDiscoveredTool): McpTool {
    return {
      mcpId: mcp.id,
      name: `${this.normalizeMcpName(mcp.name)}_${discovered.sourceName}`,
      sourceName: discovered.sourceName,
      description: discovered.description,
      group: 'mcp',
      parametersSchema: discovered.parametersSchema,
    };
  }
}
