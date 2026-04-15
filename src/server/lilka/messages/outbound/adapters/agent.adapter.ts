import { Inject, Injectable } from '@nestjs/common';
import { AgentServiceContract } from '@/server/lilka/agents/domain/contracts/agent-service.contract';
import { Result } from '@/server/shared/helpers/result.helper';
import { AgentContract } from '../../domain/contracts/agent.contract';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class AgentAdapter extends AgentContract {
  constructor(private readonly logger: PinoLogger, @Inject(AgentServiceContract) private readonly agentService: AgentServiceContract) {
    super();
    this.logger.setContext(AgentAdapter.name);
  }

  async queryAgentById(id: string): Promise<Result<any>> {
    this.logger.info(`Querying agent ${id} via adapter`);
    return this.agentService.findById(id);
  }
}
