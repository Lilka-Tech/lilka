import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgentEntity } from '../entities/agent.entity';
import { AgentToolPermissionEntity } from '../entities/agent-tool-permission.entity';
import type { AgentToolPermissionData } from '../types/agent.type';

const AGENT_RELATIONS = ['model', 'model.provider', 'skills', 'toolPermissions', 'toolPermissions.tool'] as const;
const AGENT_TOOL_RELATIONS = ['toolPermissions', 'toolPermissions.tool'] as const;

export type { AgentToolPermissionData };

@Injectable()
export class AgentRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AgentEntity)
    private readonly agentRepo: Repository<AgentEntity>,
    @InjectRepository(AgentToolPermissionEntity)
    private readonly toolPermissionRepo: Repository<AgentToolPermissionEntity>,
  ) {}

  // ----- Agents -----

  async findAll(): Promise<AgentEntity[]> {
    this.logger.info('input={}');
    const result = this.agentRepo.find({ relations: [...AGENT_RELATIONS] });
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<AgentEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.agentRepo.findOne({
      where: { id: id as string },
      relations: [...AGENT_RELATIONS],
    });
    this.logger.info('completed');
    return result;
  }

  async findByIdBare(id: string): Promise<AgentEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.agentRepo.findOne({ where: { id: id as string } });
    this.logger.info('completed');
    return result;
  }

  async findByIdWithTools(id: string): Promise<AgentEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.agentRepo.findOne({
      where: { id: id as string },
      relations: [...AGENT_TOOL_RELATIONS],
    });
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
}
