import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { type DataSource, In } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { buildFreeResourcePool } from '@/server/lilka/providers/domain/services/free-resource-pool';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { isLilkaFreeModel, LILKA_FREE_MODEL_NAME } from '@/server/shared/helpers/lilka-free-model';
import { runSerializedManagerTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { type CustomModelRouterConfig, CustomModelRouterConfigSchema, routerModelEntries } from '@/server/shared/types/custom-model-router';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { ModelEntity } from '../entities/model.entity';

export const CUSTOM_MODELS_PROVIDER = 'custom-models';

/** Resolve a selected credential without changing the shared catalog provider. */
export function modelWithCredential(model: ModelEntity, credentialId?: string): ModelEntity {
  if (!credentialId) {
    if (
      model.provider.credentials?.length &&
      !model.provider.apiKey?.trim() &&
      !model.provider.authFields?.some((field) => field.value) &&
      !ProviderClassifier.isLocal(model.provider.name)
    ) {
      return { ...model, provider: { ...model.provider, configurationRequired: true } };
    }
    return model;
  }
  if (
    model.interactionKind === 'choice' ||
    ['openai-account', 'github-copilot-account', 'ollama', 'lilka-free', CUSTOM_MODELS_PROVIDER].includes(model.provider.name)
  ) {
    throw new BadRequestException('Este modelo usa uma conexão própria e não aceita seleção de chave de API.');
  }
  const credential = model.provider.credentials?.find((item) => item.id === credentialId);
  if (!credential) throw new BadRequestException(`A chave selecionada para ${model.name} não existe neste provedor.`);
  return {
    ...model,
    credentialId,
    provider: {
      ...model.provider,
      apiKey: credential.apiKey,
      authFields: [],
      configurationRequired: !credential.apiKey.trim(),
    },
  };
}

export function assertCustomModelTarget(model: ModelEntity): void {
  if (
    model.routerConfig != null ||
    model.executionSequence != null ||
    [CUSTOM_MODELS_PROVIDER, 'lilka-free'].includes(model.provider.name) ||
    model.interactionKind === 'choice'
  ) {
    throw new BadRequestException('Selecione um modelo generativo concreto. Modelos personalizados, Lilka Free e modelos de decisão não podem ser etapas.');
  }
}

@Injectable()
export class CustomModelService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async sequence(id: UUID): Promise<ExecutionBackendEntry[]> {
    const models = this.dataSource.getRepository(ModelEntity);
    const model = await models.findOne({
      where: { id },
      relations: ['provider'],
    });
    if (!model) throw new NotFoundException('Modelo não encontrado.');
    if (model.executionSequence?.length) return model.executionSequence;
    if (!isLilkaFreeModel(model)) return [];
    const [catalog, acps] = await Promise.all([models.find({ relations: ['provider'] }), this.dataSource.getRepository(AcpProviderEntity).find()]);
    return buildFreeResourcePool(
      catalog,
      acps.map((acp) => ({ ...acp, lastTestStatus: 'ok' as const })),
    ).map(({ type, id }) => ({ type, id }));
  }

  async save(input: {
    id?: UUID;
    name: string;
    executionSequence?: ExecutionBackendEntry[];
    routerConfig?: CustomModelRouterConfig | null;
  }): Promise<ModelEntity> {
    const name = input.name.trim();
    const sequence = input.executionSequence ?? [];
    const parsedRouter = input.routerConfig == null ? null : CustomModelRouterConfigSchema.safeParse(input.routerConfig);
    if (parsedRouter && !parsedRouter.success) throw new BadRequestException(parsedRouter.error.issues.map((issue) => issue.message).join('; '));
    const router = parsedRouter?.success ? parsedRouter.data : null;
    if (router && sequence.length) throw new BadRequestException('Escolha sequência ou router para este modelo personalizado.');
    if (!name || (!router && !sequence.length) || sequence.length > 50) throw new BadRequestException('Informe um nome e pelo menos uma etapa.');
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
      if (name.toLowerCase() === LILKA_FREE_MODEL_NAME.toLowerCase() && !isLilkaFreeModel(current))
        throw new BadRequestException('O nome Lilka Free é reservado ao modelo personalizado integrado.');
      if (router && isLilkaFreeModel(current)) throw new BadRequestException('Crie um modelo personalizado para configurar um router.');
      const entries = router ? routerModelEntries(router) : sequence;
      const modelIds = entries.filter((entry) => entry.type === 'model').map((entry) => entry.id);
      const acpIds = entries.filter((entry) => entry.type === 'acp').map((entry) => entry.id);
      const concrete = modelIds.length
        ? await models.find({
            where: { id: In(modelIds) },
            relations: ['provider'],
          })
        : [];
      const acps = acpIds.length ? await manager.getRepository(AcpProviderEntity).find({ where: { id: In(acpIds) } }) : [];
      for (const entry of entries) {
        if (entry.type === 'model') {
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
        } else if (!acps.some((item) => item.id === entry.id) || entry.credentialId) {
          throw new BadRequestException('Uma etapa referencia um ACP inválido. Selecione a conexão ACP desejada.');
        }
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
