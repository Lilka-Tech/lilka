import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentLookupContract } from '../contracts/agent-lookup.contract';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type LinkAgentInput = {
  projectId: string;
  agentId: string;
};

@Injectable()
export class LinkAgentToProjectUseCase {
  constructor(
    @InjectPinoLogger(LinkAgentToProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly agentLookupContract: AgentLookupContract,
    @Optional() private readonly agentRepository?: AgentRepository,
  ) {}

  async execute(data: LinkAgentInput): Promise<ProjectEntity> {
    this.logger.debug(`input=${JSON.stringify({ projectId: data.projectId, agentId: data.agentId })}`);
    try {
      const { projectId, agentId } = data;
      const existing = await this.projectRepository.findById(projectId);
      if (!existing) {
        this.logger.warn(`project not found id=${projectId}`);
        throw new NotFoundException(`Project ${projectId} not found`);
      }

      const agent = await this.agentLookupContract.findAgentById(agentId);
      if (!agent) {
        this.logger.warn(`agent not found id=${agentId}`);
        throw new NotFoundException(`Agent ${agentId} not found`);
      }

      if (agent.scopeProjectId && agent.scopeProjectId !== projectId) {
        throw new ConflictException(`Agent ${agentId} belongs to another project and must be copied instead of linked`);
      }

      const foreignProject = (await this.projectRepository.findAll()).find(
        (project) => project.id !== projectId && (project.linkedAgentIds ?? []).includes(agentId),
      );
      if (foreignProject) {
        throw new ConflictException(`Agent ${agentId} is already linked to project "${foreignProject.name}" and must be copied instead`);
      }

      if (!agent.scopeProjectId && this.agentRepository) {
        await this.agentRepository.updateAgent(agentId as UUID, {
          scopeType: AgentScopeType.PROJECT,
          scopeProjectId: projectId as UUID,
        });
      }

      const linkedAgentIds = Array.from(new Set([...(existing.linkedAgentIds ?? []), agentId]));
      await this.projectRepository.update(projectId, { linkedAgentIds });

      const updated = await this.projectRepository.findById(projectId);
      if (!updated) {
        this.logger.error(`error=Project ${projectId} not found after update`);
        throw new NotFoundException(`Project ${projectId} not found after update`);
      }

      this.logger.debug(`completed projectId=${projectId} linkedAgentIds=${linkedAgentIds.length}`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
