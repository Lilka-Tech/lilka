import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectLinkContract } from '../contracts/project-link.contract';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class CopyAgentToProjectUseCase {
  constructor(
    @InjectPinoLogger(CopyAgentToProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    @Optional()
    @Inject(ProjectLinkContract)
    private readonly projectLink?: ProjectLinkContract,
  ) {}

  async execute(agentId: UUID, targetProjectId: UUID): Promise<AgentEntity> {
    this.logger.info(`Copying agent ${agentId} to project ${targetProjectId}`);

    const source = await this.agentRepository.findAgentById(agentId);

    const copy = await this.agentRepository.createAgent({
      type: source.type,
      name: source.name,
      description: source.description,
      emoji: source.emoji,
      systemPrompt: source.systemPrompt,
      acpCommand: source.acpCommand,
      acpArgs: source.acpArgs,
      acpEnv: source.acpEnv,
      acpOptions: source.acpOptions,
      toolUseMode: source.toolUseMode,
      skillUseMode: source.skillUseMode,
      mcpUseMode: source.mcpUseMode,
      fallbackModelIds: source.fallbackModelIds,
      fallbackAcpProviderIds: source.fallbackAcpProviderIds,
      executionSequence: source.executionSequence,
      temperature: source.temperature,
      topP: source.topP,
      presencePenalty: source.presencePenalty,
      frequencyPenalty: source.frequencyPenalty,
      reasoningEffort: source.reasoningEffort,
      contextStrategy: source.contextStrategy,
      scopeType: AgentScopeType.PROJECT,
      scopeProjectId: targetProjectId,
      ...(source.model ? { model: { id: source.model.id } } : {}),
      ...(source.acpProvider ? { acpProvider: { id: source.acpProvider.id } } : {}),
      toolCallPermissions: source.toolCallPermissions?.map((p) => ({
        kind: p.kind,
        toolId: p.toolId,
        mcpId: p.mcpId,
        skillId: p.skillId,
      })),
    });

    this.logger.info(`Agent ${agentId} copied to project ${targetProjectId} as ${copy.id}`);

    if (this.projectLink) {
      await this.projectLink.linkAgentToProject(targetProjectId, copy.id as UUID);
    }

    return copy;
  }
}
