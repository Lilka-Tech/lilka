import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { AgentRepository, type AgentWithToolPermissions } from '../repositories/agent.repository';

@Injectable()
export class QueryAgentByIdUseCase {
  constructor(
    private readonly agentsRepository: AgentRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<Result<AgentWithToolPermissions | null>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ id })}`, () => this.agentsRepository.findById(id));
  }
}
