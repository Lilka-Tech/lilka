import { Injectable } from '@nestjs/common';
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

export type UpdateAgentData = Partial<AgentEntity> & {
  modelId?: string | null;
  skillIds?: string[];
  toolPermissions?: AgentToolPermissionInput[];
  mcpPermissions?: AgentMcpPermissionInput[];
};

@Injectable()
export class UpdateAgentUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    private readonly agentPermissionRepository: AgentPermissionRepository,
    private readonly modelServiceContract: ModelServiceContract,
    private readonly skillServiceContract: SkillServiceContract,
  ) {}

  async execute(id: string, data: UpdateAgentData): Promise<AgentWithPermissions | null> {
    this.logger.info(`Updating agent with id ${id}`);

    const agent = await this.agentRepository.findById(id);
    if (!agent) {
      this.logger.info(`Agent with id ${id} not found`);
      return null;
    }

    if (data.name !== undefined) agent.name = data.name;
    if (data.description !== undefined) agent.description = data.description;
    if (data.emoji !== undefined) agent.emoji = data.emoji;
    if (data.systemPrompt !== undefined) agent.systemPrompt = data.systemPrompt;
    if (data.temperature !== undefined) agent.temperature = data.temperature;
    if (data.maxTokens !== undefined) agent.maxTokens = data.maxTokens;
    if (data.topP !== undefined) agent.topP = data.topP;
    if (data.presencePenalty !== undefined) agent.presencePenalty = data.presencePenalty;
    if (data.frequencyPenalty !== undefined) agent.frequencyPenalty = data.frequencyPenalty;

    if (data.modelId !== undefined) {
      if (data.modelId === null) {
        agent.model = null;
      } else {
        const [model, error] = await this.modelServiceContract.findById(data.modelId);
        if (error) {
          throw error;
        }
        agent.model = model ?? null;
      }
    }

    if (data.skillIds !== undefined) {
      agent.skills = data.skillIds.length ? await this.skillServiceContract.findByIds(data.skillIds) : [];
    }

    await this.agentRepository.save(agent);

    if (data.toolPermissions !== undefined) {
      await this.agentPermissionRepository.deleteToolPermissionsByAgent(id);
      if (data.toolPermissions.length) {
        await this.agentPermissionRepository.saveToolPermissions(
          data.toolPermissions.map((permission) => ({
            agentId: id,
            toolId: permission.toolId,
          })),
        );
      }
    }

    if (data.mcpPermissions !== undefined) {
      await this.agentPermissionRepository.deleteMcpPermissionsByAgent(id);
      if (data.mcpPermissions.length) {
        await this.agentPermissionRepository.saveMcpPermissions(
          data.mcpPermissions.map((permission) => ({
            agentId: id,
            mcpId: permission.mcpId,
          })),
        );
      }
    }

    const updated = await this.agentRepository.findById(id);
    if (!updated) {
      this.logger.info(`Agent with id ${id} not found after update`);
      return null;
    }

    const [hydrated] = await this.agentPermissionRepository.hydratePermissions([updated]);

    this.logger.info(`Agent with id ${id} updated`);

    return hydrated;
  }
}
