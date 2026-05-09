import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { In, Repository } from 'typeorm';
import type { AgentEntity } from '../entities/agent.entity';
import { AgentMcpPermissionEntity } from '../entities/agent-mcp-permission.entity';
import { AgentToolPermissionEntity } from '../entities/agent-tool-permission.entity';

export type AgentToolPermissionData = {
  agentId: string;
  toolId: string;
};

export type AgentMcpPermissionData = {
  agentId: string;
  mcpId: string;
};

export type AgentWithPermissions = AgentEntity & {
  toolPermissions: AgentToolPermissionEntity[];
  mcpPermissions: AgentMcpPermissionEntity[];
};

@Injectable()
export class AgentPermissionRepository {
  constructor(
    @InjectRepository(AgentToolPermissionEntity)
    private readonly toolPermissionRepository: Repository<AgentToolPermissionEntity>,
    @InjectRepository(AgentMcpPermissionEntity)
    private readonly mcpPermissionRepository: Repository<AgentMcpPermissionEntity>,
    private readonly logger: PinoLogger,
  ) {}

  async hydratePermissions(agents: AgentEntity[]): Promise<AgentWithPermissions[]> {
    this.logger.info(`Hydrating permissions for ${agents.length} agents`);

    if (agents.length === 0) {
      this.logger.info('No agents to hydrate');
      return [];
    }

    const agentIds = agents.map((agent) => agent.id);
    const [toolPermissions, mcpPermissions] = await Promise.all([
      this.toolPermissionRepository.find({
        where: { agentId: In(agentIds) },
        relations: ['tool'],
      }),
      this.mcpPermissionRepository.find({
        where: { agentId: In(agentIds) },
        relations: ['mcp'],
      }),
    ]);

    const toolPermissionsByAgent = this.groupToolPermissionsByAgent(toolPermissions);
    const mcpPermissionsByAgent = this.groupMcpPermissionsByAgent(mcpPermissions);

    const result = agents.map((agent) =>
      Object.assign(agent, {
        toolPermissions: toolPermissionsByAgent.get(agent.id) ?? [],
        mcpPermissions: mcpPermissionsByAgent.get(agent.id) ?? [],
      }),
    );

    this.logger.info(`Hydrated permissions for ${result.length} agents`);

    return result;
  }

  async deleteToolPermissionsByAgent(agentId: string): Promise<void> {
    this.logger.info(`Deleting tool permissions for agent ${agentId}`);

    await this.toolPermissionRepository.delete({ agentId: agentId as UUID });

    this.logger.info(`Deleted tool permissions for agent ${agentId}`);
  }

  async saveToolPermissions(permissions: AgentToolPermissionData[]): Promise<AgentToolPermissionEntity[]> {
    this.logger.info(`Saving ${permissions.length} tool permissions`);

    const entities = permissions.map((permission) =>
      this.toolPermissionRepository.create({
        agentId: permission.agentId as UUID,
        toolId: permission.toolId as UUID,
      }),
    );
    const result = await this.toolPermissionRepository.save(entities);

    this.logger.info(`Saved ${result.length} tool permissions`);

    return result;
  }

  async findToolPermission(agentId: string, toolId: string): Promise<AgentToolPermissionEntity | null> {
    this.logger.info(`Querying tool permission for agent ${agentId} and tool ${toolId}`);

    const result = await this.toolPermissionRepository.findOne({
      where: {
        agentId: agentId as UUID,
        toolId: toolId as UUID,
      },
    });

    this.logger.info(`Tool permission for agent ${agentId} and tool ${toolId} ${result ? 'found' : 'not found'}`);

    return result;
  }

  async saveToolPermission(permission: AgentToolPermissionData): Promise<AgentToolPermissionEntity> {
    this.logger.info(`Saving tool permission for agent ${permission.agentId} and tool ${permission.toolId}`);

    const result = await this.toolPermissionRepository.save(
      this.toolPermissionRepository.create({
        agentId: permission.agentId as UUID,
        toolId: permission.toolId as UUID,
      }),
    );

    this.logger.info(`Saved tool permission for agent ${permission.agentId} and tool ${permission.toolId}`);

    return result;
  }

  async findToolPermissionsByAgentId(agentId: string): Promise<AgentToolPermissionEntity[]> {
    this.logger.info(`Querying tool permissions for agent ${agentId}`);

    const result = await this.toolPermissionRepository.find({
      where: { agentId: agentId as UUID },
      relations: ['tool'],
    });

    this.logger.info(`Found ${result.length} tool permissions for agent ${agentId}`);

    return result;
  }

  async deleteMcpPermissionsByAgent(agentId: string): Promise<void> {
    this.logger.info(`Deleting MCP permissions for agent ${agentId}`);

    await this.mcpPermissionRepository.delete({ agentId: agentId as UUID });

    this.logger.info(`Deleted MCP permissions for agent ${agentId}`);
  }

  async saveMcpPermissions(permissions: AgentMcpPermissionData[]): Promise<AgentMcpPermissionEntity[]> {
    this.logger.info(`Saving ${permissions.length} MCP permissions`);

    const entities = permissions.map((permission) =>
      this.mcpPermissionRepository.create({
        agentId: permission.agentId as UUID,
        mcpId: permission.mcpId as UUID,
      }),
    );
    const result = await this.mcpPermissionRepository.save(entities);

    this.logger.info(`Saved ${result.length} MCP permissions`);

    return result;
  }

  async findMcpPermissionsByAgentId(agentId: string): Promise<AgentMcpPermissionEntity[]> {
    this.logger.info(`Querying MCP permissions for agent ${agentId}`);

    const result = await this.mcpPermissionRepository.find({
      where: { agentId: agentId as UUID },
      relations: ['mcp'],
    });

    this.logger.info(`Found ${result.length} MCP permissions for agent ${agentId}`);

    return result;
  }

  private groupToolPermissionsByAgent(permissions: AgentToolPermissionEntity[]): Map<UUID, AgentToolPermissionEntity[]> {
    const result = new Map<UUID, AgentToolPermissionEntity[]>();

    for (const permission of permissions) {
      const agentPermissions = result.get(permission.agentId) ?? [];
      agentPermissions.push(permission);
      result.set(permission.agentId, agentPermissions);
    }

    return result;
  }

  private groupMcpPermissionsByAgent(permissions: AgentMcpPermissionEntity[]): Map<UUID, AgentMcpPermissionEntity[]> {
    const result = new Map<UUID, AgentMcpPermissionEntity[]>();

    for (const permission of permissions) {
      const agentPermissions = result.get(permission.agentId) ?? [];
      agentPermissions.push(permission);
      result.set(permission.agentId, agentPermissions);
    }

    return result;
  }
}
