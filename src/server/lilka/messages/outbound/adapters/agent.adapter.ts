import { Inject, Injectable, Logger } from '@nestjs/common';
import { AgentServiceContract } from '@/server/lilka/agents/domain/contracts/agent-service.contract';
import { Result } from '@/server/shared/common/result.helper';
import { AgentContract } from '../../domain/contracts/agent.contract';

@Injectable()
export class AgentAdapter extends AgentContract {
  private readonly logger = new Logger(AgentAdapter.name);

  constructor(@Inject(AgentServiceContract) private readonly agentService: AgentServiceContract) {
    super();
  }

  async queryAgentById(id: string): Promise<Result<any>> {
    this.logger.log(`Querying agent ${id} via adapter`);
    return this.agentService.queryAgentById(id);
  }
}
