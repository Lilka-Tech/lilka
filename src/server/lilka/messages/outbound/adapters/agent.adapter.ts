import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AcpRegistryBindingsService } from '@/server/lilka/acps/domain/services/acp-registry-bindings.service';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { isDecisionOnly } from '@/server/lilka/cognitive-runtime/domain/services/execution-strategy';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectRuntimeContextPolicyService } from '@/server/lilka/system-behaviors/application/services/project-runtime-context-policy.service';
import { AgentContract } from '../../domain/contracts/agent.contract';

@Injectable()
export class AgentAdapter implements AgentContract {
  constructor(
    @InjectPinoLogger(AgentAdapter.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly acpBindings: AcpRegistryBindingsService,
    @Optional() private readonly projectRuntimeContextPolicy?: ProjectRuntimeContextPolicyService,
  ) {}

  private async resolveExecutionAgent(agent: AgentEntity): Promise<AgentEntity & { model: ModelEntity | null }> {
    const usesExternalAcp = [AgentType.ACP, AgentType.SYSTEM].includes(agent.type) || Boolean(agent.acpCommand || agent.acpProvider);
    if (!agent.model && !usesExternalAcp) throw new Error(`Agent ${agent.id} has no model configured`);
    return (await this.acpBindings.resolveAgent(agent)) as AgentEntity & { model: ModelEntity | null };
  }

  async queryAgentById(id: string): Promise<AgentEntity & { model: ModelEntity | null }> {
    this.logger.info(`id=${id}`);
    try {
      const agent = await this.queryAgentByIdUseCase.execute(id as UUID);
      if (!agent) {
        this.logger.debug(`completed (not found)`);
        throw new Error(`Agent ${id} not found`);
      }
      const resolved = isDecisionOnly(agent)
        ? (agent as AgentEntity & { model: ModelEntity | null })
        : await this.resolveExecutionAgent(agent);
      const effectivePolicy = this.projectRuntimeContextPolicy
        ? await this.projectRuntimeContextPolicy.resolveEffectivePolicy(resolved, resolved.scopeProjectId)
        : null;
      return effectivePolicy ? { ...resolved, cognitivePolicy: effectivePolicy } : resolved;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
