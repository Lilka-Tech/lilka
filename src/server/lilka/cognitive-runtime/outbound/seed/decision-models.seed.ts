import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionModelEntity } from '../../domain/entities/decision-model.entity';

export const FAKE_DECISION_MODEL_NAME = 'Fake Decision (deterministic)';
export const JEV_DECISION_MODEL_NAME = 'Jev (TypeSafe System One)';
export const LAYA_DECISION_MODEL_NAME = 'Laya (local MLX)';
export const LAYA_PROVIDER_NAME = 'laya-local';
export const LAYA_MODEL_NAME = 'laya-typed-decisions';
export const DEFAULT_LAYA_SYSTEM_ONE_URL = 'http://127.0.0.1:1235/v1/systemone';
export const LAYA_AUTHORITY_QUALIFIED_DOMAINS = ['tool_routing', 'tool_args_closed', 'subagent_routing'] as const;

@Injectable()
export class DecisionModelsSeed {
  constructor(
    @InjectRepository(DecisionModelEntity)
    private readonly decisionModels: Repository<DecisionModelEntity>,
    @InjectRepository(ProviderEntity)
    private readonly providers: Repository<ProviderEntity>,
    @InjectRepository(ModelEntity)
    private readonly models: Repository<ModelEntity>,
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
    let provider = await this.providers.findOne({ where: { name: LAYA_PROVIDER_NAME } });
    if (!provider) {
      provider = await this.providers.save(
        this.providers.create({
          name: LAYA_PROVIDER_NAME,
          baseUrl: 'http://127.0.0.1:1235/v1',
          configurationRequired: false,
          billingMode: ProviderBillingMode.LOCAL,
        }),
      );
    }
    const catalogModel = await this.models.findOne({ where: { name: LAYA_MODEL_NAME, provider: { id: provider.id } } });
    if (!catalogModel) {
      await this.models.save(
        this.models.create({
          name: LAYA_MODEL_NAME,
          provider,
          supportsTools: false,
          supportsStreaming: false,
          inputModalities: ['text', 'json'],
          outputModalities: ['decision:choice', 'decision:score', 'decision:noul'],
        }),
      );
    }
    const existing = await this.decisionModels.findOne({ where: { name: LAYA_DECISION_MODEL_NAME } });
    await this.decisionModels.save(
      this.decisionModels.create({
        ...existing,
        name: LAYA_DECISION_MODEL_NAME,
        backendKind: DecisionBackendKind.LAYA,
        externalModelId: 'laya-typed-decisions',
        supportsSpeculativeFanOut: true,
        providerId: provider.id,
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
