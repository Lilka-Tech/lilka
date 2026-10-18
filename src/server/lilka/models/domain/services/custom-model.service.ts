import { InjectDataSource } from '@nestjs/typeorm';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { type DataSource, In } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';
import { buildFreeResourcePool } from '@/server/lilka/providers/domain/services/free-resource-pool';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { runSerializedManagerTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { ModelEntity } from '../entities/model.entity';

export const CUSTOM_MODELS_PROVIDER = 'custom-models';

/** Resolve a selected credential without changing the shared catalog provider. */
export function modelWithCredential(model: ModelEntity, credentialId?: string): ModelEntity {
  if (!credentialId) {
    if (model.provider.credentials?.length && !model.provider.apiKey?.trim() && !model.provider.authFields?.some((field) => field.value) && !ProviderClassifier.isLocal(model.provider.name)) {
      return { ...model, provider: { ...model.provider, configurationRequired: true } };
    }
    return model;
  }
  if (
    model.interactionKind === 'choice' ||
    ['openai-account', 'github-copilot-account', 'ollama', 'apple-intelligence', 'lilka-free', CUSTOM_MODELS_PROVIDER].includes(model.provider.name)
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
  if (model.executionSequence != null || [CUSTOM_MODELS_PROVIDER, 'lilka-free'].includes(model.provider.name) || model.interactionKind === 'choice') {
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
    if (model.provider.name !== 'lilka-free') return [];
    const [catalog, acps] = await Promise.all([models.find({ relations: ['provider'] }), this.dataSource.getRepository(AcpProviderEntity).find()]);
    return buildFreeResourcePool(
      catalog,
      acps.map((acp) => ({ ...acp, lastTestStatus: 'ok' as const })),
    ).map(({ type, id }) => ({ type, id }));
  }

  async save(input: { id?: UUID; name: string; executionSequence: ExecutionBackendEntry[] }): Promise<ModelEntity> {
    const name = input.name.trim();
    if (!name || !input.executionSequence.length) throw new BadRequestException('Informe um nome e pelo menos uma etapa.');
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
      const modelIds = input.executionSequence.filter((entry) => entry.type === 'model').map((entry) => entry.id);
      const acpIds = input.executionSequence.filter((entry) => entry.type === 'acp').map((entry) => entry.id);
      const concrete = modelIds.length
        ? await models.find({
            where: { id: In(modelIds) },
            relations: ['provider'],
          })
        : [];
      const acps = acpIds.length ? await manager.getRepository(AcpProviderEntity).find({ where: { id: In(acpIds) } }) : [];
      for (const entry of input.executionSequence) {
        if (entry.type === 'model') {
          const model = concrete.find((item) => item.id === entry.id);
          if (!model) throw new BadRequestException('Uma etapa referencia um modelo inexistente.');
          assertCustomModelTarget(model);
          modelWithCredential(model, entry.credentialId);
        } else if (!acps.some((item) => item.id === entry.id) || entry.credentialId) {
          throw new BadRequestException('Uma etapa referencia um ACP inválido. Selecione a conexão ACP desejada.');
        }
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
      return models.save(
        models.create({
          ...current,
          provider,
          name: current?.provider.name === 'lilka-free' ? current.name : name,
          interactionKind: 'generative',
          executionSequence: input.executionSequence,
          supportsTools: true,
          supportsStreaming: true,
        }),
      );
    });
  }
}
