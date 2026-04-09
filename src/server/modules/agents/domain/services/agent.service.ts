import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { DeepPartial, DeleteResult, Repository } from 'typeorm';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRelationsService } from './agent-relations.service';

interface AgentToolPermissionData {
  toolId: string;
  needsApproval: boolean;
}

export interface AgentCreateData {
  name: string;
  description: string;
  systemPrompt: string;
  modelId?: string;
  toolPermissions?: AgentToolPermissionData[];
  skillIds?: string[];
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
}

export interface AgentUpdateData extends Partial<AgentCreateData> {
  id: string;
}

@Injectable()
export class AgentService {
  constructor(
    @InjectRepository(AgentEntity)
    private readonly repository: Repository<AgentEntity>,
    private readonly agentRelations: AgentRelationsService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async queryAgents(): Promise<AgentEntity[]> {
    return this.repository.find({
      relations: ['model', 'model.provider', 'toolPermissions.tool', 'skills'],
    });
  }

  async queryAgentById(id: string): Promise<AgentEntity | null> {
    return this.repository.findOne({
      where: { id },
      relations: ['model', 'model.provider', 'toolPermissions.tool', 'skills'],
    });
  }

  async createAgent(data: AgentCreateData): Promise<AgentEntity> {
    const { toolPermissions, skillIds, ...agentData } = data;

    const agent = new AgentEntity();
    Object.assign(agent, agentData);

    if (skillIds?.length) {
      agent.skills = await this.agentRelations.resolveSkills(skillIds);
    }

    const savedAgent = (await this.repository.save(agent)) as AgentEntity;

    if (toolPermissions?.length) {
      await this.agentRelations.createToolPermissions(savedAgent.id, toolPermissions);
    }

    const result = (await this.queryAgentById(savedAgent.id)) as AgentEntity;
    this.eventEmitter.emit('agent.created', result);
    return result;
  }

  async updateAgent(data: AgentUpdateData): Promise<AgentEntity | null> {
    const { toolPermissions, skillIds, modelId, ...agentData } = data;

    const updatePayload: DeepPartial<AgentEntity> = { ...agentData };
    if (modelId) {
      updatePayload.model = { id: modelId };
    }

    await this.repository.save({ id: data.id, ...updatePayload });

    if (toolPermissions !== undefined) {
      await this.agentRelations.updateToolPermissions(data.id, toolPermissions);
    }

    if (skillIds !== undefined) {
      const agent = await this.repository.findOne({ where: { id: data.id } });
      if (agent) {
        agent.skills = await this.agentRelations.resolveSkills(skillIds);
        await this.repository.save(agent);
      }
    }

    const result = await this.queryAgentById(data.id);
    if (result) this.eventEmitter.emit('agent.updated', result);
    return result;
  }

  async deleteAgent(id: string): Promise<DeleteResult> {
    const result = await this.repository.delete(id);
    this.eventEmitter.emit('agent.deleted', id);
    return result;
  }
}
