import { Injectable, Optional } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { assertCustomModelTarget, modelWithCredential } from '@/server/lilka/models/domain/services/custom-model.service';
import { buildFreeResourcePool, findLilkaFreeFacadeModel } from '@/server/lilka/providers/domain/services/free-resource-pool';
import { isSystemOneCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';

import { FreeResourceReadinessService } from './free-resource-readiness.service';

/** Resolves the virtual Lilka Free provider to remote HTTP free models at the execution boundary. */
@Injectable()
export class LilkaFreeExecutionService {
  constructor(
    private readonly models: ModelsRepository,
    @Optional() private readonly readiness?: FreeResourceReadinessService,
  ) {}

  async resolve<T extends AgentEntity>(source: T): Promise<T> {
    let working = source;
    let entries = working.resolvedExecutionSequence ?? [];

    if (!entries.some((entry) => entry.type === 'model' && isLilkaFreeModel(entry.entity))) {
      if (this.isUnconfiguredForLilkaFreeDefault(working)) {
        const models = await this.models.findAll();
        const facade = findLilkaFreeFacadeModel(models);
        const manualModelEntries = (facade?.executionSequence ?? []).filter((entry) => entry.type === 'model');
        if (manualModelEntries.length) {
          const resolved = manualModelEntries.map((entry) => {
            const model = models.find((item) => item.id === entry.id);
            if (!model) throw new Error('Uma etapa do Lilka Free referencia um modelo removido.');
            assertCustomModelTarget(model);
            return {
              type: 'model' as const,
              id: entry.id,
              entity: modelWithCredential(model, entry.credentialId),
            };
          });
          return { ...working, resolvedExecutionSequence: resolved };
        }

        const pool = buildFreeResourcePool(models).filter(
          (entry) => this.readiness?.available('model', entry.id, [entry.entity.name, entry.entity.provider]) !== false,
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

    if (!entries.some((entry) => entry.type === 'model' && isLilkaFreeModel(entry.entity))) return source;

    const models = await this.models.findAll();
    const pool = buildFreeResourcePool(models).filter(
      (entry) => this.readiness?.available('model', entry.id, [entry.entity.name, entry.entity.provider]) !== false,
    );
    if (pool.length === 0) {
      throw new Error('Nenhum recurso gratuito HTTP conectado. Abra Configurar Lilka Free para adicionar uma chave de API gratuita.');
    }

    const readiness = this.readiness;
    if (readiness) {
      const priority = (entry: (typeof pool)[number]) => readiness.priority('model', entry.id, [entry.entity.name, entry.entity.provider]);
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
    if (isSystemOneCognitiveKind(agent)) return false;
    if (agent.type === AgentType.SYSTEM || agent.type === AgentType.ACP) return false;
    if (agent.acpCommand?.trim() || agent.acpProvider) return false;
    return (agent.resolvedExecutionSequence ?? []).length === 0 && !agent.model;
  }
}
