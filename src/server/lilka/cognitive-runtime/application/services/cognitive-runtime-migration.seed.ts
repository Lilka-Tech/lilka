import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import type { CognitiveEngineRef } from '@/server/shared/types/cognitive-policy';
import type { UUID } from '@/server/shared/types/uuid';
import { createCognitivePreset } from '../../domain/services/cognitive-policy';

type SeedKey = 'system1Only' | 'system2Only' | 'system1First' | 'system2First';
type SeedRow = {
  seedKey: SeedKey;
  agentId: UUID;
  cognitivePolicy: string | null;
  decisionModelId: UUID | null;
  modelId: UUID | null;
  executionSequence: string | null;
};

const presets: Record<SeedKey, ExecutionStrategy> = {
  system1Only: ExecutionStrategy.SYSTEM_1_ONLY,
  system2Only: ExecutionStrategy.SYSTEM_2_ONLY,
  system1First: ExecutionStrategy.SYSTEM_1_FIRST,
  system2First: ExecutionStrategy.SYSTEM_2_FIRST,
};

/** Adds explicit routes only to untouched composition seeds. User-authored policies are immutable migration boundaries. */
@Injectable()
export class CognitiveRuntimeMigrationSeed {
  constructor(@InjectDataSource() private readonly database: DataSource) {}

  async migrateProject(projectId: UUID): Promise<void> {
    const rows = (await this.database.query(
      `SELECT receipt.seedKey, agent.id AS agentId, agent.cognitivePolicy, agent.decisionModelId,
                agent.modelId, agent.executionSequence
           FROM lilka_agent_seed_installation receipt
           JOIN agent_entity agent ON agent.id = receipt.agentId
          WHERE receipt.projectId = ?`,
      [projectId],
    )) as SeedRow[];
    const byKey = new Map(rows.map((row) => [row.seedKey, row]));
    const sharedDecisionId = byKey.get('system1Only')?.decisionModelId ?? byKey.get('system1First')?.decisionModelId ?? null;
    const sharedGeneration = this.generationEngines(byKey.get('system2Only'));

    for (const row of rows) {
      await this.migrateRow(row, sharedDecisionId, sharedGeneration);
    }
  }

  private async migrateRow(row: SeedRow, sharedDecisionId: UUID | null, sharedGeneration: CognitiveEngineRef[]): Promise<void> {
    if (row.cognitivePolicy !== null) return;
    const decisionId = row.decisionModelId ?? sharedDecisionId;
    const ownGenerationEngines = this.generationEngines(row);
    const policy = createCognitivePreset(presets[row.seedKey], {
      generationEngines: ownGenerationEngines.length ? ownGenerationEngines : sharedGeneration,
      decisionEngine: decisionId ? ({ kind: 'decision', id: decisionId } satisfies CognitiveEngineRef) : undefined,
      decisionSupportsConfidence: true,
    });
    await this.database.query('UPDATE agent_entity SET cognitivePolicy = ? WHERE id = ? AND cognitivePolicy IS NULL', [JSON.stringify(policy), row.agentId]);
  }

  private generationEngines(row?: SeedRow): CognitiveEngineRef[] {
    if (!row) return [];
    if (row.executionSequence) {
      try {
        const sequence = JSON.parse(row.executionSequence) as Array<{
          type: 'model' | 'acp';
          id: UUID;
        }>;
        if (sequence.length) return sequence.map(({ type, id }) => ({ kind: type, id }));
      } catch {
        // Legacy rows can contain malformed optional JSON; the direct model reference remains authoritative.
      }
    }
    return row.modelId ? [{ kind: 'model', id: row.modelId }] : [];
  }
}
