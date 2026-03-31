import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TextStreamPart, ToolSet } from 'ai';
import type { DeleteResult, Repository } from 'typeorm';
import { MessageService } from '@/server/modules/messages/domain/services/message.service';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import { SkillEntity } from '@/server/modules/skills/domain/entities/skill.entity';
import type {
  CreateAgentInput,
  ExecuteAgentInput,
  UpdateAgentInput,
} from '../../inbound/dtos/agent.dtos';
import { AgentEntity } from '../entities/agent.entity';
import { AgentToolPermissionEntity } from '../entities/agent-tool-permission.entity';

@Injectable()
export class AgentService {
  constructor(
    @InjectRepository(AgentEntity)
    private readonly repository: Repository<AgentEntity>,
    @InjectRepository(AgentToolPermissionEntity)
    private readonly toolPermissionRepository: Repository<AgentToolPermissionEntity>,
    private readonly messageService: MessageService,
  ) {}

  async queryAgents(): Promise<AgentEntity[]> {
    return this.repository.find({
      relations: ['model', 'model.provider', 'toolPermissions.tool', 'skills'],
    });
  }

  async *execute(
    input: ExecuteAgentInput,
  ): AsyncIterable<TextStreamPart<ToolSet> | SubagentStreamEvent> {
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

  async createAgent(data: CreateAgentInput): Promise<AgentEntity> {
    const { toolPermissions, skillIds, ...agentData } = data;

    const agent = new AgentEntity();
    Object.assign(agent, agentData);

    if (skillIds?.length) {
      agent.skills = await this.repository.manager.getRepository(SkillEntity).findByIds(skillIds);
    }

    const savedAgent = (await this.repository.save(agent)) as AgentEntity;

    if (toolPermissions?.length) {
      const permissions = toolPermissions.map((p) =>
        this.toolPermissionRepository.create({
          agentId: savedAgent.id,
          toolId: p.toolId,
          needsApproval: p.needsApproval,
        }),
      );
      await this.toolPermissionRepository.save(permissions);
    }

    return (await this.queryAgentById(savedAgent.id)) as AgentEntity;
  }

  async updateAgent(data: UpdateAgentInput): Promise<AgentEntity | null> {
    const { toolPermissions, skillIds, modelId, ...agentData } = data;

    const updatePayload: any = { ...agentData };
    if (modelId) {
      updatePayload.model = { id: modelId };
    }

    await this.repository.save({ id: data.id, ...updatePayload });

    if (toolPermissions !== undefined) {
      await this.toolPermissionRepository.delete({ agentId: data.id });

      if (toolPermissions.length > 0) {
        const permissions = toolPermissions.map((p) =>
          this.toolPermissionRepository.create({
            agentId: data.id,
            toolId: p.toolId,
            needsApproval: p.needsApproval,
          }),
        );
        await this.toolPermissionRepository.save(permissions);
      }
    }

    if (skillIds !== undefined) {
      const agent = await this.repository.findOne({ where: { id: data.id } });
      if (agent) {
        agent.skills = skillIds.length
          ? await this.repository.manager.getRepository(SkillEntity).findByIds(skillIds)
          : [];
        await this.repository.save(agent);
      }
    }

    return this.queryAgentById(data.id);
  }

  async deleteAgent(id: string): Promise<DeleteResult> {
    return await this.repository.delete(id);
  }
}
