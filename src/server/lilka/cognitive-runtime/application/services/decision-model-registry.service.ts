import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { DecisionModelContract } from '../../domain/contracts/decision-model.contract';
import { DecisionModelEntity } from '../../domain/entities/decision-model.entity';
import { FakeDecisionModelAdapter } from '../../outbound/adapters/fake-decision-model.adapter';
import { JevDecisionModelAdapter } from '../../outbound/adapters/jev-decision-model.adapter';

export type ResolvedDecisionModel = {
  entity: DecisionModelEntity;
  adapter: DecisionModelContract;
  apiKey?: string;
};

@Injectable()
export class DecisionModelRegistryService {
  constructor(
    @InjectRepository(DecisionModelEntity)
    private readonly decisionModels: Repository<DecisionModelEntity>,
    private readonly fakeAdapter: FakeDecisionModelAdapter,
    @Optional() private readonly jevAdapter?: JevDecisionModelAdapter,
  ) {}

  async resolve(decisionModelId: UUID): Promise<ResolvedDecisionModel | null> {
    const entity = await this.decisionModels.findOne({
      where: { id: decisionModelId },
      relations: { provider: true },
    });
    if (!entity) return null;

    const adapter = this.adapterFor(entity.backendKind);
    if (!adapter) return null;

    return {
      entity,
      adapter,
      apiKey: entity.provider?.apiKey ?? process.env.TYPESAFE_API_KEY,
    };
  }

  private adapterFor(kind: DecisionBackendKind): DecisionModelContract | null {
    switch (kind) {
      case DecisionBackendKind.FAKE:
        return this.fakeAdapter;
      case DecisionBackendKind.JEV:
        return this.jevAdapter ?? null;
      default:
        return null;
    }
  }
}
