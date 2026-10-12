import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { buildFreeResourcePool, findLilkaFreeFacadeModel } from '@/server/lilka/providers/domain/services/free-resource-pool';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';

type AgentExecutionDraft = {
  type?: AgentType;
  acpCommand?: string | null;
  acpProviderId?: string | null;
  executionSequence?: ExecutionBackendEntry[];
};

/** Applies Lilka Free as the default model backend when the free pool is configured. */
@Injectable()
export class AgentLilkaFreeDefaultService {
  constructor(
    private readonly models: ModelsRepository,
    @InjectRepository(AcpProviderEntity) private readonly acps: Repository<AcpProviderEntity>,
  ) {}

  async defaultExecutionSequenceIfEligible(draft: AgentExecutionDraft): Promise<ExecutionBackendEntry[] | undefined> {
    if (!this.isEligibleForDefault(draft)) return undefined;

    const [allModels, allAcps] = await Promise.all([this.models.findAll(), this.acps.find()]);
    if (buildFreeResourcePool(allModels, allAcps).length === 0) return undefined;

    const facade = findLilkaFreeFacadeModel(allModels);
    if (!facade) return undefined;

    return [{ type: 'model', id: facade.id as UUID }];
  }

  private isEligibleForDefault(draft: AgentExecutionDraft): boolean {
    if (draft.type === AgentType.SYSTEM || draft.type === AgentType.ACP) return false;
    if (draft.acpCommand?.trim() || draft.acpProviderId) return false;
    const sequence = draft.executionSequence ?? [];
    return sequence.length === 0;
  }
}
