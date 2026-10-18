import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { assertCustomModelTarget, modelWithCredential } from '@/server/lilka/models/domain/services/custom-model.service';
import { buildFreeResourcePool, findLilkaFreeFacadeModel } from '@/server/lilka/providers/domain/services/free-resource-pool';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

import { FreeResourceReadinessService } from './free-resource-readiness.service';

/** Resolves the virtual provider at the execution boundary, never in catalog/UI reads. */
@Injectable()
export class LilkaFreeExecutionService {
  constructor(
    private readonly models: ModelsRepository,
    @InjectRepository(AcpProviderEntity) private readonly acps: Repository<AcpProviderEntity>,
    @Optional() private readonly readiness?: FreeResourceReadinessService,
  ) {}

  async resolve<T extends AgentEntity>(source: T): Promise<T> {
    let working = source;
    let entries = working.resolvedExecutionSequence ?? [];

    if (!entries.some((entry) => entry.type === 'model' && entry.entity.provider?.name === ProviderName.LILKA_FREE)) {
      if (this.isUnconfiguredForLilkaFreeDefault(working)) {
        const [models, acps] = await Promise.all([this.models.findAll(), this.acps.find()]);
        const facade = findLilkaFreeFacadeModel(models);
        if (facade?.executionSequence?.length) {
          const resolved = facade.executionSequence.map((entry) => {
            if (entry.type === 'model') {
              const model = models.find((item) => item.id === entry.id);
              if (!model) throw new Error('Uma etapa do Lilka Free referencia um modelo removido.');
              assertCustomModelTarget(model);
              return {
                type: 'model' as const,
                id: entry.id,
                entity: modelWithCredential(model, entry.credentialId),
              };
            }
            const acp = acps.find((item) => item.id === entry.id);
            if (!acp) throw new Error('Uma etapa do Lilka Free referencia um ACP removido.');
            return { type: 'acp' as const, id: entry.id, entity: acp };
          });
          return { ...working, resolvedExecutionSequence: resolved };
        }

        const pool = buildFreeResourcePool(
          models,
          acps.map((acp) => ({ ...acp, lastTestStatus: 'ok' as const })),
        ).filter(
          (entry) =>
            this.readiness?.available(
              entry.type,
              entry.id,
              entry.type === 'model' ? [entry.entity.name, entry.entity.provider] : [entry.entity, true, null],
            ) !== false,
        );
        if (facade && pool.length > 0) {
          working = {
            ...working,
            model: facade,
            resolvedExecutionSequence: [{ type: 'model', id: facade.id, entity: facade }],
          };
          entries = working.resolvedExecutionSequence ?? [];
        }
      } else {
        return source;
      }
    }

    if (!entries.some((entry) => entry.type === 'model' && entry.entity.provider?.name === ProviderName.LILKA_FREE)) return source;

    const [models, acps] = await Promise.all([this.models.findAll(), this.acps.find()]);
    const pool = buildFreeResourcePool(
      models,
      acps.map((acp) => ({ ...acp, lastTestStatus: 'ok' as const })),
    ).filter(
      (entry) =>
        this.readiness?.available(entry.type, entry.id, entry.type === 'model' ? [entry.entity.name, entry.entity.provider] : [entry.entity, true, null]) !==
        false,
    );
    if (pool.length === 0)
      throw new Error('Nenhum recurso gratuito conectado. Abra Configurar Lilka Free para conectar agentes ou adicionar uma chave de API.');

    const readiness = this.readiness;
    if (readiness) {
      const priority = (entry: (typeof pool)[number]) =>
        readiness.priority(entry.type, entry.id, entry.type === 'model' ? [entry.entity.name, entry.entity.provider] : [entry.entity, true, null]);
      pool.sort((a, b) => priority(a) - priority(b));
    }

    // Selecting the facade owns its fallbacks: a saved paid fallback cannot escape the free pool.
    return {
      ...working,
      resolvedExecutionSequence: pool,
      acpOptions: null,
      lilkaFreeRouting: true,
    };
  }

  private isUnconfiguredForLilkaFreeDefault(agent: AgentEntity): boolean {
    if (agent.type === AgentType.SYSTEM || agent.type === AgentType.ACP) return false;
    if (agent.acpCommand?.trim() || agent.acpProvider) return false;
    return (agent.resolvedExecutionSequence ?? []).length === 0 && !agent.model;
  }
}
