import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelServiceContract } from '@/server/lilka/models/domain/contracts/model-service.contract';
import { SkillServiceContract } from '@/server/lilka/skills/domain/contracts/skill-service.contract';
import { AgentEntity } from '../entities/agent.entity';
import { AgentNotFoundError } from '../errors/agent-not-found.error';
import { AgentsRepository } from '../repositories/agents.repository';
import type { AgentCreateData } from '../types/agent.type';
import { QueryAgentByIdUseCase } from './query-agent-by-id.use-case';

@Injectable()
export class CreateAgentUseCase {
  constructor(
    private readonly agentsRepository: AgentsRepository,
    @Inject(ModelServiceContract) private readonly modelsContract: ModelServiceContract,
    @Inject(SkillServiceContract) private readonly skillsContract: SkillServiceContract,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: AgentCreateData): Promise<AgentEntity> {
    this.logger.info(`Creating agent: ${data.name}`);
    const agent = this.agentsRepository.createAgentDraft({
      name: data.name,
      description: data.description,
      systemPrompt: data.systemPrompt,
      temperature: data.temperature,
      maxTokens: data.maxTokens,
      topP: data.topP,
      presencePenalty: data.presencePenalty,
      frequencyPenalty: data.frequencyPenalty,
    });

    if (data.modelId) {
      const [model] = await this.modelsContract.findById(data.modelId);
      if (model) agent.model = model;
    }

    if (data.skillIds?.length) {
      agent.skills = await this.skillsContract.findByIds(data.skillIds);
    }

    const saved = await this.agentsRepository.saveAgent(agent);

    if (data.toolPermissions?.length) {
      await this.agentsRepository.saveToolPermissions(
        data.toolPermissions.map((tp) => ({
          agentId: saved.id,
          toolId: tp.toolId,
          needsApproval: tp.needsApproval,
        })),
      );
    }

    const result = await this.queryAgentByIdUseCase.execute(saved.id);
    if (!result) {
      this.logger.error(`Failed to retrieve created agent ${saved.id}`);
      throw new AgentNotFoundError(saved.id);
    }
    this.logger.info(`Agent created successfully: ${result.id}`);
    return result;
  }
}
