import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import type { DeepPartial, DeleteResult, Repository } from 'typeorm';
import { MessageService } from '@/server/modules/messages/domain/services/message.service';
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

export interface AgentExecutionRequest {
  agentId: string;
  userPrompt: string;
  conversationId: string;
  agencyId?: string;
  stepId?: string;
  commandId?: string;
}

@Injectable()
export class AgentService {
  constructor(
    @InjectRepository(AgentEntity)
    private readonly repository: Repository<AgentEntity>,
    private readonly agentRelations: AgentRelationsService,
    private readonly messageService: MessageService,
  ) {}

  async queryAgents(): Promise<AgentEntity[]> {
    return this.repository.find({
      relations: ['model', 'model.provider', 'toolPermissions.tool', 'skills'],
    });
  }

  async *execute(input: AgentExecutionRequest): AsyncIterable<TextStreamPart<ToolSet> | SubagentStreamEvent> {
    const agent = await this.queryAgentById(input.agentId);
    if (!agent) throw new Error(`Agent with id ${input.agentId} not found`);

    const options = {
      userPrompt: input.userPrompt,
      conversationId: input.conversationId,
      agencyId: input.agencyId,
      stepId: input.stepId,
      commandId: input.commandId,
    };

    yield* this.messageService.generateStream(agent, options);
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

    return (await this.queryAgentById(savedAgent.id)) as AgentEntity;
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

    return this.queryAgentById(data.id);
  }

  async deleteAgent(id: string): Promise<DeleteResult> {
    return await this.repository.delete(id);
  }
}
