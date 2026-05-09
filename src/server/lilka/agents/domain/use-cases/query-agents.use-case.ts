import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentRepository } from '../repositories/agent.repository';
import { AgentPermissionRepository, type AgentWithPermissions } from '../repositories/agent-permission.repository';

@Injectable()
export class QueryAgentsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    private readonly agentPermissionRepository: AgentPermissionRepository,
  ) {}

  async execute(): Promise<AgentWithPermissions[]> {
    this.logger.info('Querying agents');

    const agents = await this.agentRepository.findAll();
    const result = await this.agentPermissionRepository.hydratePermissions(agents);

    this.logger.info(`Agents found: ${result.length}`);

    return result;
  }
}
