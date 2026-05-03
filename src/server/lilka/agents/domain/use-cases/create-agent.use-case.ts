import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { ModelServiceContract } from '../contracts/model-service.contract';
import { SkillServiceContract } from '../contracts/skill-service.contract';
import type { AgentCreateData } from '../dtos/agent.dto';
import { AgentRepository, type AgentWithToolPermissions } from '../repositories/agent.repository';
import { QueryAgentByIdUseCase } from './query-agent-by-id.use-case';

@Injectable()
export class CreateAgentUseCase {
  constructor(
    private readonly agentsRepository: AgentRepository,
    private readonly modelsContract: ModelServiceContract,
    private readonly skillsContract: SkillServiceContract,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: AgentCreateData): Promise<Result<AgentWithToolPermissions>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ name: data.name })}`, async () => {
      const agent = this.agentsRepository.createAgentDraft({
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
          })),
        );
      }

      if (data.mcpPermissions?.length) {
        await this.agentsRepository.saveMcpPermissions(
          data.mcpPermissions.map((permission) => ({
            agentId: saved.id,
            mcpId: permission.mcpId,
          })),
        );
      }

      const [result, error] = await this.queryAgentByIdUseCase.execute(saved.id);
      if (error || !result) {
        throw error || new NotFoundException(`Agent ${saved.id} not found`);
      }
      return result;
    });
  }
}
