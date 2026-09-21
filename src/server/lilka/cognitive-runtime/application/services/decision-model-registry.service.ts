import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { UUID } from '@/server/shared/types/uuid';
import type { DecisionModelContract } from '../../domain/contracts/decision-model.contract';
import { DecisionModelEntity } from '../../domain/entities/decision-model.entity';
import { decisionCognitiveCapabilities, modelCognitiveCapabilities } from '../../domain/services/cognitive-engine-capabilities';
import type { CognitiveCapability, CognitiveEngineRef } from '../../domain/types/cognitive-policy.types';
import { FakeDecisionModelAdapter } from '../../outbound/adapters/fake-decision-model.adapter';
import { JevDecisionModelAdapter } from '../../outbound/adapters/jev-decision-model.adapter';
import { ModelDecisionAdapter } from '../../outbound/adapters/model-decision.adapter';

export type ResolvedDecisionModel = {
  entity: DecisionModelEntity;
  adapter: DecisionModelContract;
  apiKey?: string;
};

export type ResolvedCognitiveDecisionEngine = {
  ref: CognitiveEngineRef;
  name?: string;
  adapter: DecisionModelContract;
  backend: string;
  capabilities: CognitiveCapability[];
  supportsSpeculativeFanOut: boolean;
  backendConfig?: Record<string, unknown>;
  externalModelId?: string;
  apiKey?: string;
};

@Injectable()
export class DecisionModelRegistryService {
  constructor(
    @InjectRepository(DecisionModelEntity)
    private readonly decisionModels: Repository<DecisionModelEntity>,
    private readonly fakeAdapter: FakeDecisionModelAdapter,
    @Optional() private readonly jevAdapter?: JevDecisionModelAdapter,
    @Optional() @InjectRepository(ModelEntity) private readonly models?: Repository<ModelEntity>,
    @Optional() private readonly aiPort?: AiPort,
  ) {}

  async resolveEngine(ref: CognitiveEngineRef): Promise<ResolvedCognitiveDecisionEngine | null> {
    if (ref.kind === 'acp') return null;
    if (ref.kind === 'model') {
      const model = await this.models?.findOne({
        where: { id: ref.id },
        relations: { provider: true },
      });
      if (!model?.provider || !this.aiPort) return null;
      return {
        ref,
        name: model.name,
        adapter: new ModelDecisionAdapter(this.aiPort, model),
        backend: 'model',
        capabilities: modelCognitiveCapabilities(model),
        supportsSpeculativeFanOut: false,
        externalModelId: model.name,
      };
    }
    const resolved = await this.resolve(ref.id);
    if (!resolved) return null;
    const supportsSpeculativeFanOut = resolved.entity.supportsSpeculativeFanOut !== false && resolved.adapter.supportsSpeculativeFanOut();
    return {
      ref,
      name: resolved.entity.name,
      adapter: resolved.adapter,
      backend: resolved.entity.backendKind,
      capabilities: decisionCognitiveCapabilities({
        confidence: resolved.adapter.capabilities?.().confidence.supported === true,
        speculativeFanOut: supportsSpeculativeFanOut,
      }),
      supportsSpeculativeFanOut,
      backendConfig: resolved.entity.config ?? undefined,
      externalModelId: resolved.entity.externalModelId,
      apiKey: resolved.apiKey,
    };
  }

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
      case DecisionBackendKind.LAYA:
        return this.jevAdapter ?? null;
      default:
        return null;
    }
  }
}
