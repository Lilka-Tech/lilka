import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentEntity } from '../entities/agent.entity';
import { AgentToolPermissionEntity } from '../entities/agent-tool-permission.entity';
import type { AgentToolPermissionData } from '../types/agent.type';
import { PinoLogger } from 'nestjs-pino';

const AGENT_RELATIONS = ['model', 'skills', 'toolPermissions', 'toolPermissions.tool'] as const;
const AGENT_TOOL_RELATIONS = ['toolPermissions', 'toolPermissions.tool'] as const;

export type { AgentToolPermissionData };

@Injectable()
export class AgentsRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AgentEntity)
    private readonly agentRepo: Repository<AgentEntity>,
    @InjectRepository(AgentToolPermissionEntity)
    private readonly toolPermissionRepo: Repository<AgentToolPermissionEntity>,
  ) {
    this.logger.setContext(AgentsRepository.name);
  }

  // ----- Agents -----

  async findAll(): Promise<AgentEntity[]> {
    this.logger.info('Fetching all agents');
    return this.agentRepo.find({ relations: [...AGENT_RELATIONS] });
  }

  async findById(id: string): Promise<AgentEntity | null> {
    this.logger.info(`Fetching agent by id: ${id}`);
    return this.agentRepo.findOne({
      where: { id: id as string },
      relations: [...AGENT_RELATIONS],
    });
  }

  async findByIdBare(id: string): Promise<AgentEntity | null> {
    this.logger.info(`Fetching agent bare by id: ${id}`);
    return this.agentRepo.findOne({ where: { id: id as string } });
  }

  async findByIdWithTools(id: string): Promise<AgentEntity | null> {
    this.logger.info(`Fetching agent with tools by id: ${id}`);
    return this.agentRepo.findOne({
      where: { id: id as string },
      relations: [...AGENT_TOOL_RELATIONS],
    });
  }

  createAgentDraft(data: Partial<AgentEntity>): AgentEntity {
    return this.agentRepo.create(data);
  }

  async saveAgent(agent: AgentEntity): Promise<AgentEntity> {
    this.logger.info(`Saving agent: ${agent.name || agent.id}`);
    return this.agentRepo.save(agent);
  }

  async removeAgent(agent: AgentEntity): Promise<void> {
    this.logger.info(`Removing agent: ${agent.id}`);
    await this.agentRepo.remove(agent);
  }

  // ----- Tool Permissions -----

  async findEnabledToolIds(agentId: string): Promise<string[]> {
    const permissions = await this.toolPermissionRepo.find({
      where: { agentId: agentId as string },
      select: ['toolId'],
    });
    return permissions.map((p) => p.toolId);
  }

  async deleteToolPermissionsByAgent(agentId: string): Promise<void> {
    await this.toolPermissionRepo.delete({ agentId: agentId as string });
  }

  async saveToolPermissions(
    permissions: AgentToolPermissionData[],
  ): Promise<AgentToolPermissionEntity[]> {
    const entities = permissions.map((p) => this.toolPermissionRepo.create(p));
    return this.toolPermissionRepo.save(entities);
  }

  async findToolPermission(
    agentId: string,
    toolId: string,
  ): Promise<AgentToolPermissionEntity | null> {
    return this.toolPermissionRepo.findOne({ where: { agentId: agentId as string, toolId: toolId as string } });
  }

  async saveToolPermission(
    permission: AgentToolPermissionData,
  ): Promise<AgentToolPermissionEntity> {
    this.logger.info(
      `Saving tool permission for agent ${permission.agentId} tool ${permission.toolId}`,
    );
    return this.toolPermissionRepo.save(this.toolPermissionRepo.create(permission));
  }
}
