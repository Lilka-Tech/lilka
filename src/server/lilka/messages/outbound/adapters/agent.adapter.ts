import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import type { Result } from '@/server/shared/types/result-helper.type';
import { AgentContract } from '../../domain/contracts/agent.contract';

@Injectable()
export class AgentAdapter extends AgentContract {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(QueryAgentByIdUseCase) private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
  ) {
    super();
  }

  async queryAgentById(id: string): Promise<Result<AgentEntity>> {
    this.logger.info(`id=${id}`);
    try {
      const result = await this.queryAgentByIdUseCase.execute(id);
      if (!result) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(new Error(`Agent ${id} not found`));
      }
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
