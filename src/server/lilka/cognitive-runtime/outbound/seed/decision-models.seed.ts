import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionModelEntity } from '../../domain/entities/decision-model.entity';

export const FAKE_DECISION_MODEL_NAME = 'Fake Decision (deterministic)';
export const JEV_DECISION_MODEL_NAME = 'Jev (TypeSafe System One)';
export const LAYA_DECISION_MODEL_NAME = 'Laya (local MLX)';
export const DEFAULT_LAYA_SYSTEM_ONE_URL = 'http://127.0.0.1:1235/v1/systemone';
export const LAYA_AUTHORITY_QUALIFIED_DOMAINS = ['tool_routing', 'tool_args_closed', 'subagent_routing'] as const;

@Injectable()
export class DecisionModelsSeed {
  constructor(
    @InjectRepository(DecisionModelEntity)
    private readonly decisionModels: Repository<DecisionModelEntity>,
    @InjectRepository(ProviderEntity)
    private readonly providers: Repository<ProviderEntity>,
  ) {}

  async runPostListenBootstrap(): Promise<void> {
    await this.ensureFakeModel();
    await this.ensureJevModel();
    await this.ensureLayaModel();
  }

  private async ensureFakeModel(): Promise<void> {
    const existing = await this.decisionModels.findOne({ where: { name: FAKE_DECISION_MODEL_NAME } });
    if (existing) return;

    await this.decisionModels.save(
      this.decisionModels.create({
        name: FAKE_DECISION_MODEL_NAME,
        backendKind: DecisionBackendKind.FAKE,
        externalModelId: 'fake-deterministic',
        supportsSpeculativeFanOut: true,
        config: { routingAction: 'SYSTEM_2' },
      }),
    );
  }

  private async ensureJevModel(): Promise<void> {
    const existing = await this.decisionModels.findOne({ where: { name: JEV_DECISION_MODEL_NAME } });
    if (existing) return;

    let provider = await this.providers.findOne({ where: { name: ProviderName.TYPESAFE } });
    if (!provider) {
      provider = await this.providers.save(
        this.providers.create({
          name: ProviderName.TYPESAFE,
          baseUrl: 'https://api.typesafe.ai',
          configurationRequired: true,
        }),
      );
    }

    await this.decisionModels.save(
      this.decisionModels.create({
        name: JEV_DECISION_MODEL_NAME,
        backendKind: DecisionBackendKind.JEV,
        externalModelId: 'jev-latest',
        supportsSpeculativeFanOut: true,
        providerId: provider.id,
      }),
    );
  }

  private async ensureLayaModel(): Promise<void> {
    const existing = await this.decisionModels.findOne({ where: { name: LAYA_DECISION_MODEL_NAME } });
    await this.decisionModels.save(
      this.decisionModels.create({
        ...existing,
        name: LAYA_DECISION_MODEL_NAME,
        backendKind: DecisionBackendKind.LAYA,
        externalModelId: 'laya-typed-decisions',
        supportsSpeculativeFanOut: true,
        config: {
          ...(existing?.config ?? {}),
          backend: DecisionBackendKind.LAYA,
          endpoint: DEFAULT_LAYA_SYSTEM_ONE_URL,
          checkpoint: 'laya-typed-decisions-mlx',
          authorityQualifiedDomains: [...LAYA_AUTHORITY_QUALIFIED_DOMAINS],
          authorityQualificationLanguage: 'en',
          maxCandidatesPerQuestion: 20,
          confidenceThresholds: {
            tool_routing: 0.1,
            tool_args_closed: 0.1,
            subagent_routing: 0.1,
          },
          confidenceSemantics: 'normalized_entropy',
        },
      }),
    );
  }
}
