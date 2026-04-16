import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { AgentServiceContract } from '../../domain/contracts/agent-service.contract';
import { AgentEntity } from '../../domain/entities/agent.entity';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '../../domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '../../domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';

@Injectable()
export class AgentAdapter extends AgentServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly deleteAgentUseCase: DeleteAgentUseCase,
  ) {
    super();
  }

  async findById(id: string): Promise<Result<AgentEntity>> {
    this.logger.info(`id=${id}`);
    try {
      const agent = await this.queryAgentByIdUseCase.execute(id);
      if (!agent) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(new Error(`Agent ${id} not found`));
      }
      this.logger.info(`completed`);
      return ResultHelper.ok(agent);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async findAll(): Promise<Result<AgentEntity[]>> {
    this.logger.info('Fetching all agents');
    return ResultHelper.wrap(this.queryAgentsUseCase.execute());
  }

  async create(data: { name: string; description: string; systemPrompt: string }): Promise<Result<AgentEntity>> {
    this.logger.info({ name: data.name }, 'Creating agent');
    return ResultHelper.wrap(this.createAgentUseCase.execute(data));
  }

  async update(id: string, data: { name?: string; description?: string; systemPrompt?: string }): Promise<Result<AgentEntity | null>> {
    this.logger.info({ id }, 'Updating agent');
    return ResultHelper.wrap(this.updateAgentUseCase.execute({ id, ...data }));
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.info({ id }, 'Deleting agent');
    return ResultHelper.wrap(this.deleteAgentUseCase.execute(id));
  }
}
