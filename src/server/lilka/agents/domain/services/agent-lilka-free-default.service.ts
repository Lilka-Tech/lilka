import { Injectable } from '@nestjs/common';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { buildFreeResourcePool, findLilkaFreeFacadeModel } from '@/server/lilka/providers/domain/services/free-resource-pool';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';

type AgentExecutionDraft = {
  type?: AgentType;
  cognitiveKind?: AgentCognitiveKind;
  acpCommand?: string | null;
  acpProviderId?: string | null;
  executionSequence?: ExecutionBackendEntry[];
};

/** Applies Lilka Free as the default model backend when the remote HTTP free pool is configured. */
@Injectable()
export class AgentLilkaFreeDefaultService {
  constructor(private readonly models: ModelsRepository) {}

  async defaultExecutionSequenceIfEligible(draft: AgentExecutionDraft): Promise<ExecutionBackendEntry[] | undefined> {
    if (!this.isEligibleForDefault(draft)) return undefined;

    const allModels = await this.models.findAll();
    if (buildFreeResourcePool(allModels).length === 0) return undefined;

    const facade = findLilkaFreeFacadeModel(allModels);
    if (!facade) return undefined;

    return [{ type: 'model', id: facade.id as UUID }];
  }

  private isEligibleForDefault(draft: AgentExecutionDraft): boolean {
    if (draft.cognitiveKind === AgentCognitiveKind.SYSTEM_1) return false;
    if (draft.type === AgentType.SYSTEM || draft.type === AgentType.ACP || draft.type === AgentType.ACP_DIRECT) return false;
    if (draft.acpCommand?.trim() || draft.acpProviderId) return false;
    const sequence = draft.executionSequence ?? [];
    return sequence.length === 0;
  }
}
