import { Injectable } from '@nestjs/common';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentImprovementTargetContract, type ImprovementAgentTarget } from '../../domain/contracts/improvement-targets.contract';

@Injectable()
export class AgentImprovementTargetAdapter implements AgentImprovementTargetContract {
  constructor(
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
  ) {}

  queryById(id: UUID): Promise<ImprovementAgentTarget> {
    return this.queryAgentByIdUseCase.execute(id);
  }

  updateSystemPrompt(id: UUID, systemPrompt: string): Promise<ImprovementAgentTarget> {
    return this.updateAgentUseCase.execute(id, { systemPrompt });
  }
}
