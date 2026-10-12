import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';

export const REMOVE_SYSTEM_ONE_ENGINE_MIGRATION_ID = '202610081200-remove-system-one-engine';

type AgentRow = {
  id: string;
  executionSequence: string | null;
  modelId: string | null;
};

@Injectable()
export class RemoveSystemOneEngineMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const existing = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ? LIMIT 1', [
        REMOVE_SYSTEM_ONE_ENGINE_MIGRATION_ID,
      ])) as Array<{ id: string }>;
      if (existing.length > 0) return;

      const choiceModels = (await manager.query('SELECT id FROM model_entity WHERE interactionKind = ?', ['choice'])) as Array<{ id: string }>;
      const choiceModelIds = new Set(choiceModels.map(({ id }) => id));
      const generativeModels = (await manager.query('SELECT id FROM model_entity WHERE interactionKind = ? ORDER BY name', ['generative'])) as Array<{
        id: string;
      }>;
      const firstGenerativeId = generativeModels[0]?.id ?? null;

      const agentColumns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      const hasDecisionGraph = agentColumns.some(({ name }) => name === 'decisionGraph');
      const hasActionSurface = agentColumns.some(({ name }) => name === 'actionSurface');
      const hasGenerationModelId = agentColumns.some(({ name }) => name === 'generationModelId');

      if (hasDecisionGraph || hasActionSurface || hasGenerationModelId) {
        const clears: string[] = [];
        if (hasDecisionGraph) clears.push('decisionGraph = NULL');
        if (hasActionSurface) clears.push('actionSurface = NULL');
        if (hasGenerationModelId) clears.push('generationModelId = NULL');
        await manager.query(`UPDATE agent_entity SET ${clears.join(', ')}`);
      }

      const agents = (await manager.query('SELECT id, executionSequence, modelId FROM agent_entity')) as AgentRow[];
      let migratedSequences = 0;
      for (const agent of agents) {
        let sequence: ExecutionBackendEntry[] = [];
        try {
          sequence = JSON.parse(agent.executionSequence ?? '[]') as ExecutionBackendEntry[];
        } catch {
          sequence = [];
        }
        if (!Array.isArray(sequence)) sequence = [];

        const hasChoiceEntry = sequence.some((entry) => entry.type === 'model' && choiceModelIds.has(entry.id));
        const legacyChoiceModel = agent.modelId && choiceModelIds.has(agent.modelId);
        if (!hasChoiceEntry && !legacyChoiceModel) continue;

        const nextSequence = sequence.filter((entry) => !(entry.type === 'model' && choiceModelIds.has(entry.id)));
        const firstGenerativeInSequence = nextSequence.find((entry) => entry.type === 'model' && !choiceModelIds.has(entry.id));
        const replacementModelId = firstGenerativeInSequence?.type === 'model' ? firstGenerativeInSequence.id : firstGenerativeId;

        await manager.query('UPDATE agent_entity SET executionSequence = ?, modelId = ? WHERE id = ?', [
          JSON.stringify(nextSequence),
          replacementModelId,
          agent.id,
        ]);
        migratedSequences += 1;
      }

      for (const column of ['decisionGraph', 'actionSurface', 'generationModelId'] as const) {
        if (agentColumns.some(({ name }) => name === column)) {
          await manager.query(`ALTER TABLE "agent_entity" DROP COLUMN "${column}"`);
        }
      }

      const mcpColumns = (await manager.query('PRAGMA table_info("mcp_entity")')) as Array<{ name: string }>;
      if (mcpColumns.some(({ name }) => name === 'actionSurfaceExpansion')) {
        await manager.query('ALTER TABLE "mcp_entity" DROP COLUMN "actionSurfaceExpansion"');
      }

      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        REMOVE_SYSTEM_ONE_ENGINE_MIGRATION_ID,
        JSON.stringify({ migratedSequences, droppedAgentColumns: ['decisionGraph', 'actionSurface', 'generationModelId'], droppedMcpColumn: 'actionSurfaceExpansion' }),
      ]);
    });
  }
}
