import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../../domain/entities/agent.entity';

/**
 * One-time boot migration that populates the `executionSequence` field from the
 * legacy separate fields (`model`, `fallbackModelIds`, `acpProvider`,
 * `fallbackAcpProviderIds`).
 *
 * Idempotent: only touches agents whose `executionSequence` is empty (`[]`) AND
 * that have at least one legacy backend configured.
 */
@Injectable()
export class ExecutionSequenceMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(ExecutionSequenceMigrationSeed.name)
    private readonly logger: PinoLogger,
    private readonly dataSource: DataSource,
  ) {}

  async onApplicationBootstrap() {
    const repository = this.dataSource.getRepository(AgentEntity);
    const agents = await repository.find({
      relations: ['model', 'acpProvider'],
    });

    let migratedCount = 0;

    for (const agent of agents) {
      const currentSequence = agent.executionSequence ?? [];
      if (currentSequence.length > 0) continue;

      const sequence = this.buildSequenceFromLegacyFields(agent);
      if (sequence.length === 0) continue;

      await repository.createQueryBuilder().update(AgentEntity).set({ executionSequence: sequence }).where('id = :id', { id: agent.id }).execute();
      migratedCount++;
    }

    if (migratedCount > 0) {
      this.logger.info(`Migrated executionSequence for ${migratedCount} agent(s) from legacy fields`);
    }
  }

  private buildSequenceFromLegacyFields(agent: AgentEntity): ExecutionBackendEntry[] {
    return buildExecutionSequenceFromLegacy(agent);
  }
}

/**
 * Builds an `executionSequence` array from the legacy separate fields.
 * Exported for use in tests and other migration utilities.
 */
export function buildExecutionSequenceFromLegacy(agent: {
  model?: { id: string } | null;
  fallbackModelIds?: string[];
  acpProvider?: { id: string } | null;
  fallbackAcpProviderIds?: string[];
  acpCommand?: string | null;
  type?: string;
}): ExecutionBackendEntry[] {
  const sequence: ExecutionBackendEntry[] = [];

  const hasAcpProvider = Boolean(agent.acpProvider?.id);
  const hasModel = Boolean(agent.model?.id);
  const isAcpType = agent.type === AgentType.ACP || Boolean(agent.acpCommand);

  if (isAcpType || hasAcpProvider) {
    // ACP backends first
    if (agent.acpProvider?.id) {
      sequence.push({ type: 'acp', id: agent.acpProvider.id as UUID });
    }
    for (const id of agent.fallbackAcpProviderIds ?? []) {
      if (id && !sequence.some((e) => e.type === 'acp' && e.id === id)) {
        sequence.push({ type: 'acp', id: id as UUID });
      }
    }
    // If agent also has model (shouldn't happen with old normalization, but defensive)
    if (hasModel && agent.model?.id) {
      sequence.push({ type: 'model', id: agent.model.id as UUID });
    }
    for (const id of agent.fallbackModelIds ?? []) {
      if (id && !sequence.some((e) => e.type === 'model' && e.id === id)) {
        sequence.push({ type: 'model', id: id as UUID });
      }
    }
  } else if (hasModel) {
    // Model backends
    sequence.push({ type: 'model', id: agent.model!.id as UUID });
    for (const id of agent.fallbackModelIds ?? []) {
      if (id && !sequence.some((e) => e.type === 'model' && e.id === id)) {
        sequence.push({ type: 'model', id: id as UUID });
      }
    }
    // If agent has ACP fallbacks too (defensive)
    if (agent.acpProvider?.id) {
      sequence.push({ type: 'acp', id: agent.acpProvider.id as UUID });
    }
    for (const id of agent.fallbackAcpProviderIds ?? []) {
      if (id && !sequence.some((e) => e.type === 'acp' && e.id === id)) {
        sequence.push({ type: 'acp', id: id as UUID });
      }
    }
  }

  return sequence;
}
