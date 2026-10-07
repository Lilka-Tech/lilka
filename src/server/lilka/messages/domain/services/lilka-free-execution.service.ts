import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { FREE_ACP_REGISTRY_IDS, isFreeModel } from '@/server/lilka/providers/domain/services/free-provider-allowlist.config';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';

/** Resolves the virtual provider at the execution boundary, never in catalog/UI reads. */
@Injectable()
export class LilkaFreeExecutionService {
  constructor(
    private readonly models: ModelsRepository,
    @InjectRepository(AcpProviderEntity) private readonly acps: Repository<AcpProviderEntity>,
  ) {}

  async resolve<T extends AgentEntity>(source: T): Promise<T> {
    const entries = source.resolvedExecutionSequence ?? [];
    if (!entries.some((entry) => entry.type === 'model' && entry.entity.provider?.name === ProviderName.LILKA_FREE)) return source;

    const [models, acps] = await Promise.all([this.models.findAll(), this.acps.find()]);
    const pool: ResolvedExecutionEntry[] = [
      ...models
        .filter((model) => model.interactionKind !== 'choice' && isFreeModel(model))
        .filter((model) => Boolean(model.provider?.apiKey?.trim()) || ProviderClassifier.isLocal(model.provider?.name ?? ''))
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((entity) => ({ type: 'model' as const, id: entity.id, entity })),
      ...FREE_ACP_REGISTRY_IDS.flatMap((registryId) =>
        acps
          .filter((provider) => provider.registryId === registryId && provider.lastTestStatus === 'ok')
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((entity) => ({ type: 'acp' as const, id: entity.id, entity })),
      ),
    ];
    if (pool.length === 0)
      throw new Error('Nenhum recurso gratuito conectado. Abra Configurar Lilka Free para conectar agentes ou adicionar uma chave de API.');

    // Selecting the facade owns its fallbacks: a saved paid fallback cannot escape the free pool.
    return { ...source, resolvedExecutionSequence: pool, acpOptions: null, lilkaFreeRouting: true };
  }
}
