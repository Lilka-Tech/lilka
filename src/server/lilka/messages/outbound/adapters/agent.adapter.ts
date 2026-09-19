import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AcpRegistryBindingsService } from '@/server/lilka/acps/domain/services/acp-registry-bindings.service';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentContract } from '../../domain/contracts/agent.contract';

@Injectable()
export class AgentAdapter implements AgentContract {
  constructor(
    @InjectPinoLogger(AgentAdapter.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly acpBindings: AcpRegistryBindingsService,
  ) {}

  async queryAgentById(id: string): Promise<AgentEntity & { model: ModelEntity | null }> {
    this.logger.info(`id=${id}`);
    try {
      const agent = await this.queryAgentByIdUseCase.execute(id as UUID);
      if (!agent) {
        this.logger.debug(`completed (not found)`);
        throw new Error(`Agent ${id} not found`);
      }
      // Explicit policies resolve only their saved engine references in the shared runtime.
      if (agent.cognitivePolicy) return agent as AgentEntity & { model: ModelEntity | null };
      // The closed runtime uses only its decision backend, not model/ACP bindings.
      if (agent.executionStrategy === ExecutionStrategy.SYSTEM_1_ONLY) return agent as AgentEntity & { model: ModelEntity | null };
      const usesExternalAcp = [AgentType.ACP, AgentType.SYSTEM].includes(agent.type) || Boolean(agent.acpCommand || agent.acpProvider);
      if (!agent.model && !usesExternalAcp) {
        this.logger.debug(`completed (model not found)`);
        throw new Error(`Agent ${id} has no model configured`);
      }
      this.logger.debug(`completed`);
      return (await this.acpBindings.resolveAgent(agent)) as AgentEntity & { model: ModelEntity | null };
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
