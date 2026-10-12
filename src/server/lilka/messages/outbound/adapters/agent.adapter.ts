import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AcpRegistryBindingsService } from '@/server/lilka/acps/domain/services/acp-registry-bindings.service';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentContract } from '../../domain/contracts/agent.contract';
import { LilkaFreeExecutionService } from '../../domain/services/lilka-free-execution.service';

@Injectable()
export class AgentAdapter implements AgentContract {
  constructor(
    @InjectPinoLogger(AgentAdapter.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly acpBindings: AcpRegistryBindingsService,
    private readonly freeExecution: LilkaFreeExecutionService,
  ) {}

  private usesExternalAcp(agent: AgentEntity): boolean {
    return [AgentType.ACP, AgentType.SYSTEM].includes(agent.type) || Boolean(agent.acpCommand || agent.acpProvider);
  }

  private async resolveExecutionAgent(agent: AgentEntity): Promise<AgentEntity & { model: ModelEntity | null }> {
    const resolved = (await this.freeExecution.resolve(await this.acpBindings.resolveAgent(agent))) as AgentEntity & { model: ModelEntity | null };
    if (!resolved.model && !this.usesExternalAcp(resolved)) throw new Error(`Agent ${agent.id} has no model configured`);
    return resolved;
  }

  async queryAgentById(id: string): Promise<AgentEntity & { model: ModelEntity | null }> {
    this.logger.info(`id=${id}`);
    try {
      const agent = await this.queryAgentByIdUseCase.execute(id as UUID);
      if (!agent) {
        this.logger.debug(`completed (not found)`);
        throw new Error(`Agent ${id} not found`);
      }
      return await this.resolveExecutionAgent(agent);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
