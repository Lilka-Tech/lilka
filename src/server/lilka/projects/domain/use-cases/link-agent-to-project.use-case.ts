import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentLookupContract } from '../contracts/agent-lookup.contract';
import { type LinkAgentInput, ProjectDto } from '../dtos/project.dto';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';

export type { LinkAgentInput };

@Injectable()
export class LinkAgentToProjectUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly agentLookupContract: AgentLookupContract,
  ) {
    this.logger.setContext(LinkAgentToProjectUseCase.name);
  }

  async execute(data: LinkAgentInput): Promise<ProjectEntity> {
    this.logger.info(`input=${JSON.stringify({ projectId: data.projectId, agentId: data.agentId })}`);
    try {
      const parseResult = ProjectDto.LinkAgentInput.safeParse(data);
      if (!parseResult.success) {
        this.logger.warn(`validation error=${parseResult.error.message}`);
        throw new BadRequestException(parseResult.error.message);
      }

      const { projectId, agentId } = parseResult.data;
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

      const linkedAgentIds = Array.from(new Set([...(existing.linkedAgentIds ?? []), agentId]));
      await this.projectRepository.update(projectId, { linkedAgentIds });

      const updated = await this.projectRepository.findById(projectId);
      if (!updated) {
        this.logger.error(`error=Project ${projectId} not found after update`);
        throw new NotFoundException(`Project ${projectId} not found after update`);
      }

      this.logger.info(`completed projectId=${projectId} linkedAgentIds=${linkedAgentIds.length}`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
