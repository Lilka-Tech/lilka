import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectLinkContract } from '../contracts/project-link.contract';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

const PROTECTED_AGENT_NAMES = new Set(['Assistente Geral', 'Orch', 'Memory Manager']);

@Injectable()
export class DeleteAgentUseCase {
  constructor(
    @InjectPinoLogger(DeleteAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    @Optional()
    @Inject(ProjectLinkContract)
    private readonly projectLinkContract?: ProjectLinkContract,
  ) {}

  async execute(id: UUID): Promise<AgentEntity> {
    this.logger.info(`Deleting agent with id ${id}`);

    const agent = await this.agentRepository.findAgentById(id);
    if (agent.type === AgentType.SYSTEM || PROTECTED_AGENT_NAMES.has(agent.name)) {
      throw new BadRequestException(`Built-in or system agent cannot be deleted: ${agent.name}`);
    }

    await this.projectLinkContract?.unlinkAgentFromAllProjects(id);

    const deleted = await this.agentRepository.deleteAgent(id);

    this.logger.info(`Agent with id ${id} deleted`);

    return deleted;
  }
}
