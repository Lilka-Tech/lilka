import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelServiceContract } from '../contracts/model-service.contract';
import { SkillServiceContract } from '../contracts/skill-service.contract';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';
import { AgentPermissionRepository, type AgentWithPermissions } from '../repositories/agent-permission.repository';

type AgentToolPermissionInput = {
  toolId: string;
};

type AgentMcpPermissionInput = {
  mcpId: string;
};

export type CreateAgentData = Partial<AgentEntity> & {
  modelId?: string;
  skillIds?: string[];
  toolPermissions?: AgentToolPermissionInput[];
  mcpPermissions?: AgentMcpPermissionInput[];
};

@Injectable()
export class CreateAgentUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    private readonly agentPermissionRepository: AgentPermissionRepository,
    private readonly modelServiceContract: ModelServiceContract,
    private readonly skillServiceContract: SkillServiceContract,
  ) {}

  async execute(data: CreateAgentData): Promise<AgentWithPermissions> {
    this.logger.info(`Creating agent with name ${data.name}`);

    const agent = this.agentRepository.create({
      name: data.name,
      description: data.description,
      emoji: data.emoji ?? null,
      systemPrompt: data.systemPrompt,
      temperature: data.temperature,
      maxTokens: data.maxTokens,
      topP: data.topP,
      presencePenalty: data.presencePenalty,
      frequencyPenalty: data.frequencyPenalty,
    });

    if (data.modelId) {
      const [model, error] = await this.modelServiceContract.findById(data.modelId);
      if (error) {
        throw error;
      }
      if (model) {
        agent.model = model;
      }
    }

    if (data.skillIds?.length) {
      agent.skills = await this.skillServiceContract.findByIds(data.skillIds);
    }

    const saved = await this.agentRepository.save(agent);

    if (data.toolPermissions?.length) {
      await this.agentPermissionRepository.saveToolPermissions(
        data.toolPermissions.map((permission) => ({
          agentId: saved.id,
          toolId: permission.toolId,
        })),
      );
    }

    if (data.mcpPermissions?.length) {
      await this.agentPermissionRepository.saveMcpPermissions(
        data.mcpPermissions.map((permission) => ({
          agentId: saved.id,
          mcpId: permission.mcpId,
        })),
      );
    }

    const result = await this.agentRepository.findById(saved.id);
    if (!result) {
      throw new NotFoundException(`Agent ${saved.id} not found`);
    }

    const [hydrated] = await this.agentPermissionRepository.hydratePermissions([result]);

    this.logger.info(`Agent with id ${saved.id} created`);

    return hydrated;
  }
}
