import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { In, Repository } from 'typeorm';
import type { AgentMcpPermissionData, AgentToolPermissionData } from '../dtos/agent.dto';
import { AgentEntity } from '../entities/agent.entity';
import { AgentMcpPermissionEntity } from '../entities/agent-mcp-permission.entity';
import { AgentToolPermissionEntity } from '../entities/agent-tool-permission.entity';

const AGENT_RELATIONS = ['model', 'model.provider', 'skills'] as const;

export type AgentWithToolPermissions = AgentEntity & {
  toolPermissions: AgentToolPermissionEntity[];
  mcpPermissions: AgentMcpPermissionEntity[];
};

export type { AgentMcpPermissionData, AgentToolPermissionData };

@Injectable()
export class AgentRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AgentEntity)
    private readonly agentRepo: Repository<AgentEntity>,
    @InjectRepository(AgentToolPermissionEntity)
    private readonly toolPermissionRepo: Repository<AgentToolPermissionEntity>,
    @InjectRepository(AgentMcpPermissionEntity)
    private readonly mcpPermissionRepo: Repository<AgentMcpPermissionEntity>,
  ) {}

  private async hydratePermissions(agents: AgentEntity[]): Promise<AgentWithToolPermissions[]> {
    if (agents.length === 0) return [];
    const agentIds = agents.map((a) => a.id);
    const [toolPermissions, mcpPermissions] = await Promise.all([
      this.toolPermissionRepo.find({
        where: { agentId: In(agentIds) },
        relations: ['tool'],
      }),
      this.mcpPermissionRepo.find({
        where: { agentId: In(agentIds) },
        relations: ['mcp'],
      }),
    ]);
    const toolBucket = new Map<string, AgentToolPermissionEntity[]>();
    for (const p of toolPermissions) {
      const list = toolBucket.get(p.agentId) ?? [];
      list.push(p);
      toolBucket.set(p.agentId, list);
    }
    const mcpBucket = new Map<string, AgentMcpPermissionEntity[]>();
    for (const p of mcpPermissions) {
      const list = mcpBucket.get(p.agentId) ?? [];
      list.push(p);
      mcpBucket.set(p.agentId, list);
    }
    return agents.map((agent) =>
      Object.assign(agent, {
        toolPermissions: toolBucket.get(agent.id) ?? [],
        mcpPermissions: mcpBucket.get(agent.id) ?? [],
      }),
    );
  }

  // ----- Agents -----

  async findAll(): Promise<AgentWithToolPermissions[]> {
    this.logger.info('input={}');
    const agents = await this.agentRepo.find({ relations: [...AGENT_RELATIONS] });
    const result = await this.hydratePermissions(agents);
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<AgentWithToolPermissions | null> {
    this.logger.info(`input=${id}`);
    const agent = await this.agentRepo.findOne({
      where: { id: id as string },
      relations: [...AGENT_RELATIONS],
    });
    if (!agent) {
      this.logger.info('completed');
      return null;
    }
    const [result] = await this.hydratePermissions([agent]);
    this.logger.info('completed');
    return result;
  }

  async findByIdBare(id: string): Promise<AgentEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.agentRepo.findOne({ where: { id: id as string } });
    this.logger.info('completed');
    return result;
  }

  async findByIdWithTools(id: string): Promise<AgentWithToolPermissions | null> {
    this.logger.info(`input=${id}`);
    const agent = await this.agentRepo.findOne({ where: { id: id as string } });
    if (!agent) {
      this.logger.info('completed');
      return null;
    }
    const [result] = await this.hydratePermissions([agent]);
    this.logger.info('completed');
    return result;
  }

  createAgentDraft(data: Partial<AgentEntity>): AgentEntity {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const result = this.agentRepo.create(data);
    this.logger.info('completed');
    return result;
  }

  async saveAgent(agent: AgentEntity): Promise<AgentEntity> {
    this.logger.info(`input=${agent.name || agent.id}`);
    const result = this.agentRepo.save(agent);
    this.logger.info('completed');
    return result;
  }

  async removeAgent(agent: AgentEntity): Promise<void> {
    this.logger.info(`input=${agent.id}`);
    await this.agentRepo.remove(agent);
    this.logger.info('completed');
  }

  // ----- Tool Permissions -----

  async findEnabledToolIds(agentId: string): Promise<string[]> {
    this.logger.info(`input=${agentId}`);
    const permissions = await this.toolPermissionRepo.find({
      where: { agentId: agentId as string },
      select: ['toolId'],
    });
    const result = permissions.map((p) => p.toolId);
    this.logger.info('completed');
    return result;
  }

  async deleteToolPermissionsByAgent(agentId: string): Promise<void> {
    this.logger.info(`input=${agentId}`);
    await this.toolPermissionRepo.delete({ agentId: agentId as string });
    this.logger.info('completed');
  }

  async saveToolPermissions(permissions: AgentToolPermissionData[]): Promise<AgentToolPermissionEntity[]> {
    this.logger.info(`input=${JSON.stringify(permissions)}`);
    const entities = permissions.map((p) => this.toolPermissionRepo.create(p));
    const result = this.toolPermissionRepo.save(entities);
    this.logger.info('completed');
    return result;
  }

  async findToolPermission(agentId: string, toolId: string): Promise<AgentToolPermissionEntity | null> {
    this.logger.info(`input=${JSON.stringify({ agentId, toolId })}`);
    const result = this.toolPermissionRepo.findOne({ where: { agentId: agentId as string, toolId: toolId as string } });
    this.logger.info('completed');
    return result;
  }

  async saveToolPermission(permission: AgentToolPermissionData): Promise<AgentToolPermissionEntity> {
    this.logger.info(`input=${JSON.stringify(permission)}`);
    const result = this.toolPermissionRepo.save(this.toolPermissionRepo.create(permission));
    this.logger.info('completed');
    return result;
  }

  async findByIdWithExportRelations(id: string): Promise<AgentEntity | null> {
    this.logger.info(`input=${id}`);
    const result = await this.agentRepo.findOne({
      where: { id },
      relations: ['model', 'model.provider', 'skills', 'skills.group'],
    });
    this.logger.info(`completed`);
    return result;
  }

  async findToolPermissionsByAgentId(agentId: string): Promise<AgentToolPermissionEntity[]> {
    this.logger.info(`input=${agentId}`);
    const result = await this.toolPermissionRepo.find({
      where: { agentId },
      relations: ['tool'],
    });
    this.logger.info(`completed`);
    return result;
  }

  // ----- MCP Permissions -----

  async deleteMcpPermissionsByAgent(agentId: string): Promise<void> {
    this.logger.info(`input=${agentId}`);
    await this.mcpPermissionRepo.delete({ agentId: agentId as string });
    this.logger.info(`completed`);
  }

  async saveMcpPermissions(permissions: AgentMcpPermissionData[]): Promise<AgentMcpPermissionEntity[]> {
    this.logger.info(`input=${JSON.stringify(permissions)}`);
    const entities = permissions.map((p) => this.mcpPermissionRepo.create(p));
    const result = this.mcpPermissionRepo.save(entities);
    this.logger.info(`completed`);
    return result;
  }

  async findMcpPermissionsByAgentId(agentId: string): Promise<AgentMcpPermissionEntity[]> {
    this.logger.info(`input=${agentId}`);
    const result = await this.mcpPermissionRepo.find({
      where: { agentId },
      relations: ['mcp'],
    });
    this.logger.info(`completed`);
    return result;
  }
}
