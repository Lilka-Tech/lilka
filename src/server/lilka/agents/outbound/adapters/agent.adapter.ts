import { Injectable } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { AgentServiceContract } from '../../domain/contracts/agent-service.contract';
import { AgentEntity } from '../../domain/entities/agent.entity';
import type { AgentCreateData, AgentUpdateData } from '../../domain/types/agent.type';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '../../domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '../../domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class AgentAdapter extends AgentServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly deleteAgentUseCase: DeleteAgentUseCase,
  ) {
    super();
    this.logger.setContext(AgentAdapter.name);
  }

  async findAll(): Promise<Result<AgentEntity[]>> {
    this.logger.info('Fetching all agents via adapter');
    return ResultHelper.wrap(this.queryAgentsUseCase.execute());
  }

  async findById(id: string): Promise<Result<AgentEntity>> {
    this.logger.info(`Fetching agent ${id} via adapter`);
    const agent = await this.queryAgentByIdUseCase.execute(id);
    if (!agent) {
      return ResultHelper.fail(new Error(`Agent ${id} not found`));
    }
    return ResultHelper.ok(agent);
  }

  async create(data: Partial<AgentEntity>): Promise<Result<AgentEntity>> {
    this.logger.info('Creating agent via adapter');
    return ResultHelper.wrap(this.createAgentUseCase.execute(data as AgentCreateData));
  }

  async update(id: string, data: Partial<AgentEntity>): Promise<Result<AgentEntity>> {
    this.logger.info(`Updating agent ${id} via adapter`);
    const updateData: AgentUpdateData = { id, ...data } as AgentUpdateData;
    const result = await this.updateAgentUseCase.execute(updateData);
    if (!result) {
      return ResultHelper.fail(new Error(`Agent ${id} not found for update`));
    }
    return ResultHelper.ok(result);
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.info(`Deleting agent ${id} via adapter`);
    return ResultHelper.wrap(this.deleteAgentUseCase.execute(id));
  }
}
