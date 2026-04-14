import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { AgentServiceContract } from '../../domain/contracts/agent-service.contract';
import { AgentEntity } from '../../domain/entities/agent.entity';
import {
  type AgentCreateData,
  AgentService,
  type AgentUpdateData,
} from '../../domain/services/agent.service';

@Injectable()
export class AgentAdapter extends AgentServiceContract {
  private readonly logger = new Logger(AgentAdapter.name);

  constructor(private readonly agentService: AgentService) {
    super();
  }

  async findAll(): Promise<Result<AgentEntity[]>> {
    this.logger.log('Fetching all agents via adapter');
    return ResultHelper.wrap(this.agentService.queryAgents());
  }

  async findById(id: string): Promise<Result<AgentEntity>> {
    this.logger.log(`Fetching agent ${id} via adapter`);
    const agent = await this.agentService.queryAgentById(id);
    if (!agent) {
      return ResultHelper.fail(new Error(`Agent ${id} not found`));
    }
    return ResultHelper.ok(agent);
  }

  async create(data: Partial<AgentEntity>): Promise<Result<AgentEntity>> {
    this.logger.log('Creating agent via adapter');
    return ResultHelper.wrap(this.agentService.createAgent(data as AgentCreateData));
  }

  async update(id: string, data: Partial<AgentEntity>): Promise<Result<AgentEntity>> {
    this.logger.log(`Updating agent ${id} via adapter`);
    const updateData: AgentUpdateData = { id, ...data } as AgentUpdateData;
    const result = await this.agentService.updateAgent(updateData);
    if (!result) {
      return ResultHelper.fail(new Error(`Agent ${id} not found for update`));
    }
    return ResultHelper.ok(result);
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.log(`Deleting agent ${id} via adapter`);
    return ResultHelper.wrap(this.agentService.deleteAgent(id));
  }
}
