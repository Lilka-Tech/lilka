import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { AgentContract } from '../../domain/contracts/agent.contract';
import type { AgentSnapshot } from '../../domain/dtos/messages.dto';
import { AgentSnapshotMapper } from '../mappers/agent-snapshot.mapper';

@Injectable()
export class AgentAdapter implements AgentContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly agentSnapshotMapper: AgentSnapshotMapper,
  ) {}

  async queryAgentById(id: string): Promise<Result<AgentSnapshot>> {
    this.logger.info(`id=${id}`);
    try {
      const [agent, err] = await this.queryAgentByIdUseCase.execute(id);
      if (err || !agent) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(err || new Error(`Agent ${id} not found`));
      }
      this.logger.info(`completed`);
      return ResultHelper.ok(this.agentSnapshotMapper.toSnapshot(agent));
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
