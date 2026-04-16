import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelServiceContract } from '@/server/lilka/models/domain/contracts/model-service.contract';
import { SkillServiceContract } from '@/server/lilka/skills/domain/contracts/skill-service.contract';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';
import type { AgentUpdateData } from '../types/agent.type';
import { QueryAgentByIdUseCase } from './query-agent-by-id.use-case';

@Injectable()
export class UpdateAgentUseCase {
  constructor(
    private readonly agentsRepository: AgentRepository,
    @Inject(ModelServiceContract) private readonly modelsContract: ModelServiceContract,
    @Inject(SkillServiceContract) private readonly skillsContract: SkillServiceContract,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: AgentUpdateData): Promise<AgentEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const agent = await this.agentsRepository.findById(data.id);
      if (!agent) {
        this.logger.warn(`error=Agent ${data.id} not found for update`);
        return null;
      }

      if (data.name !== undefined) agent.name = data.name;
      if (data.description !== undefined) agent.description = data.description;
      if (data.systemPrompt !== undefined) agent.systemPrompt = data.systemPrompt;
      if (data.temperature !== undefined) agent.temperature = data.temperature;
      if (data.maxTokens !== undefined) agent.maxTokens = data.maxTokens;
      if (data.topP !== undefined) agent.topP = data.topP;
      if (data.presencePenalty !== undefined) agent.presencePenalty = data.presencePenalty;
      if (data.frequencyPenalty !== undefined) agent.frequencyPenalty = data.frequencyPenalty;

      if (data.modelId !== undefined) {
        if (data.modelId === null) {
          agent.model = undefined;
        } else {
          const [model] = await this.modelsContract.findById(data.modelId);
          agent.model = model ?? undefined;
        }
      }

      if (data.skillIds !== undefined) {
        agent.skills = data.skillIds.length ? await this.skillsContract.findByIds(data.skillIds) : [];
      }

      await this.agentsRepository.saveAgent(agent);

      if (data.toolPermissions !== undefined) {
        await this.agentsRepository.deleteToolPermissionsByAgent(data.id);
        if (data.toolPermissions.length) {
          await this.agentsRepository.saveToolPermissions(
            data.toolPermissions.map((tp) => ({
              agentId: data.id,
              toolId: tp.toolId,
              needsApproval: tp.needsApproval,
            })),
          );
        }
      }

      const result = await this.queryAgentByIdUseCase.execute(data.id);
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
