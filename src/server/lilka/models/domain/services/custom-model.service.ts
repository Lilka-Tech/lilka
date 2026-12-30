import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { type DataSource, In } from 'typeorm';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { buildFreeResourcePool } from '@/server/lilka/providers/domain/services/free-resource-pool';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { isLilkaFreeModel, LILKA_FREE_MODEL_NAME } from '@/server/shared/helpers/lilka-free-model';
import { runSerializedManagerTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { type CustomModelRouterConfig, CustomModelRouterConfigSchema, routerModelEntries } from '@/server/shared/types/custom-model-router';
import { ACP_CUSTOM_MODEL_UNSUPPORTED_ERROR, type ExecutionBackendEntry, type ModelExecutionEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { ModelEntity } from '../entities/model.entity';

import { assertCustomModelTarget, CUSTOM_MODELS_PROVIDER, modelWithCredential } from './custom-model.helpers';

export { assertCustomModelTarget, CUSTOM_MODELS_PROVIDER, modelWithCredential } from './custom-model.helpers';

@Injectable()
export class CustomModelService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async sequence(id: UUID): Promise<ModelExecutionEntry[]> {
    const models = this.dataSource.getRepository(ModelEntity);
    const model = await models.findOne({
      where: { id },
      relations: ['provider'],
    });
    if (!model) throw new NotFoundException('Modelo não encontrado.');
    if (model.executionSequence?.length) {
      return model.executionSequence.filter((entry): entry is ModelExecutionEntry => entry.type === 'model');
    }
    if (!isLilkaFreeModel(model)) return [];
    const catalog = await models.find({ relations: ['provider'] });
    return buildFreeResourcePool(catalog).map(({ id: modelId }) => ({ type: 'model' as const, id: modelId }));
  }

  private parseRouterConfig(routerConfig: CustomModelRouterConfig | null | undefined): CustomModelRouterConfig | null {
    if (routerConfig == null) return null;
    const parsed = CustomModelRouterConfigSchema.safeParse(routerConfig);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((issue) => issue.message).join('; '));
    }
    return parsed.data;
  }

  private assertValidStrategy(name: string, sequence: ExecutionBackendEntry[] | null, router: CustomModelRouterConfig | null, restoreAuto: boolean): void {
    const stepCount = sequence ? sequence.length : 0;
    const hasNoTarget = !router && !restoreAuto && stepCount === 0;
    if (router && stepCount > 0) throw new BadRequestException('Escolha sequência ou router para este modelo personalizado.');
    if (!name || hasNoTarget || stepCount > 250) throw new BadRequestException('Informe um nome e pelo menos uma etapa.');
    this.assertModelOnlySequence(sequence);
  }

  private assertModelOnlySequence(sequence: ExecutionBackendEntry[] | null): void {
    if (sequence?.some((entry) => entry.type !== 'model')) throw new BadRequestException(ACP_CUSTOM_MODEL_UNSUPPORTED_ERROR);
  }

  private validateSaveInput(
    input: { name: string; executionSequence?: ExecutionBackendEntry[] | null; routerConfig?: CustomModelRouterConfig | null },
    allowAutoPool: boolean,
  ): {
    name: string;
    sequence: ExecutionBackendEntry[] | null;
    router: CustomModelRouterConfig | null;
  } {
    const name = input.name.trim();
    const restoreAuto = allowAutoPool && input.executionSequence === null;
    const sequence = restoreAuto ? null : (input.executionSequence ?? []);
    const router = this.parseRouterConfig(input.routerConfig);
    this.assertValidStrategy(name, sequence, router, restoreAuto);
    return { name, sequence, router };
  }

  async save(input: {
    id?: UUID;
    name: string;
    executionSequence?: ExecutionBackendEntry[] | null;
    routerConfig?: CustomModelRouterConfig | null;
  }): Promise<ModelEntity> {
    if (!input.id) this.validateSaveInput(input, false);
    return runSerializedManagerTransaction(this.dataSource.manager, async (manager) => {
      const models = manager.getRepository(ModelEntity);
      let current: ModelEntity | null = null;
      if (input.id) {
        current = await models.findOne({
          where: { id: input.id },
          relations: ['provider'],
        });
        if (!current) throw new NotFoundException('Modelo personalizado não encontrado.');
        if (![CUSTOM_MODELS_PROVIDER, 'lilka-free'].includes(current.provider.name)) throw new BadRequestException('Este modelo não é personalizado.');
      }
      const { name, sequence, router } = this.validateSaveInput(input, Boolean(current && isLilkaFreeModel(current)));
      if (name.toLowerCase() === LILKA_FREE_MODEL_NAME.toLowerCase() && !isLilkaFreeModel(current))
        throw new BadRequestException('O nome Lilka Free é reservado ao modelo personalizado integrado.');
      if (router && isLilkaFreeModel(current)) throw new BadRequestException('Crie um modelo personalizado para configurar um router.');
      const entries = router ? routerModelEntries(router) : (sequence ?? []);
      if (entries.some((entry) => entry.type !== 'model')) {
        throw new BadRequestException(ACP_CUSTOM_MODEL_UNSUPPORTED_ERROR);
      }
      const modelIds = entries.map((entry) => entry.id);
      const concrete = modelIds.length
        ? await models.find({
            where: { id: In(modelIds) },
            relations: ['provider'],
          })
        : [];
      for (const entry of entries) {
        const model = concrete.find((item) => item.id === entry.id);
        if (!model) throw new BadRequestException('Uma etapa referencia um modelo inexistente.');
        if (router && model.provider.name === 'github-copilot-account')
          throw new BadRequestException('GitHub Copilot não oferece suporte a chamadas paralelas de router. Selecione outro modelo.');
        const isDecisor = router && entry === router.decisionModel;
        if (isDecisor && model.interactionKind === 'choice') {
          if (model.routerConfig || model.executionSequence != null || [CUSTOM_MODELS_PROVIDER, 'lilka-free'].includes(model.provider.name))
            throw new BadRequestException('O decisor deve ser um modelo concreto.');
        } else assertCustomModelTarget(model);
        modelWithCredential(model, entry.credentialId);
      }
      if (router && router.mode !== 'select' && !router.synthesisModel) {
        const decision = concrete.find((model) => model.id === router.decisionModel.id);
        if (decision?.interactionKind === 'choice')
          throw new BadRequestException('Selecione um modelo generativo para mesclar respostas quando o decisor for System 1.');
      }
      const providers = manager.getRepository(ProviderEntity);
      let provider =
        current?.provider ??
        (await providers.findOne({
          where: { name: CUSTOM_MODELS_PROVIDER },
        }));
      if (!provider)
        provider = await providers.save(
          providers.create({
            name: CUSTOM_MODELS_PROVIDER,
            baseUrl: '',
            configurationRequired: false,
            billingMode: ProviderBillingMode.UNKNOWN,
          }),
        );
      const candidateModels = router
        ? router.candidates.map((entry) => concrete.find((model) => model.id === entry.id)).filter((model): model is ModelEntity => Boolean(model))
        : [];
      const synthesisTarget =
        router?.mode !== 'select' ? concrete.find((model) => model.id === (router?.synthesisModel ?? router?.decisionModel)?.id) : undefined;
      const generationModels = [...candidateModels, ...(synthesisTarget?.interactionKind === 'generative' ? [synthesisTarget] : [])];
      const contextWindows = generationModels.map((model) => model.contextWindow).filter((value): value is number => typeof value === 'number' && value > 0);
      const knownInputModalities = generationModels.filter((model) => model.inputModalities?.length);
      const routerMetadata = router
        ? {
            contextWindow: contextWindows.length ? Math.min(...contextWindows) : undefined,
            inputModalities:
              knownInputModalities.length === generationModels.length
                ? [...new Set(knownInputModalities[0].inputModalities)].filter((modality) =>
                    knownInputModalities.every((model) => model.inputModalities?.includes(modality)),
                  )
                : [],
          }
        : {};
      const saved = await models.save(
        models.create({
          ...current,
          provider,
          name: current && isLilkaFreeModel(current) ? current.name : name,
          interactionKind: 'generative',
          executionSequence: router ? null : sequence,
          routerConfig: router,
          supportsTools: router ? candidateModels.every((model) => model.supportsTools !== false) : true,
          supportsStreaming: true,
          ...routerMetadata,
        }),
      );
      // TypeORM skips undefined on updates; explicitly clear stale limits if metadata became unknown.
      if (router && !contextWindows.length) {
        await models
          .createQueryBuilder()
          .update()
          .set({ contextWindow: () => 'NULL' })
          .where('id = :id', { id: saved.id })
          .execute();
        delete saved.contextWindow;
      }
      return saved;
    });
  }
}
