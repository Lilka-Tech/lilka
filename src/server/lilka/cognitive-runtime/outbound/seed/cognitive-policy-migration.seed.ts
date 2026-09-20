import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { CognitivePolicyAgentConfig } from '../../domain/services/cognitive-policy';
import { migrateLegacyComposition } from '../../domain/services/legacy-composition';

const MIGRATION_ID = '202609191800-cognitive-policy-v1';
const COMPOSITION_MIGRATION_ID = '202609192100-agent-composition-v1';
const V0_PROJECT_BEHAVIOR_MIGRATION_ID = '202609201200-cognitive-policy-v0-project-behaviors';

@Injectable()
export class CognitivePolicyMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!columns.some(({ name }) => name === 'cognitivePolicy')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "cognitivePolicy" text');
      }
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ table: 'agent_entity', nullableColumn: 'cognitivePolicy', version: 1 }),
      ]);
      const names = new Set(columns.map(({ name }) => name));
      if (!names.has('id') || !names.has('executionStrategy')) return;
      const rows = (await manager.query('SELECT * FROM "agent_entity" WHERE "cognitivePolicy" IS NULL')) as Array<Record<string, unknown>>;
      const migrated: string[] = [];
      const pending: Array<{ agentId: string; reason: string }> = [];
      const parse = (value: unknown) => (typeof value === 'string' && value ? JSON.parse(value) : value);
      for (const row of rows) {
        const agentId = String(row.id);
        try {
          // Register the exact existing command/env once; no process is started and no provider is substituted.
          if (row.acpCommand && !row.acpProviderId && !(parse(row.executionSequence) as unknown[] | undefined)?.length) {
            const tables = await manager.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'acp_provider_entity'");
            if (!tables.length || !names.has('acpProviderId')) {
              pending.push({ agentId, reason: 'inline_acp_requires_provider_registration' });
              continue;
            }
            const args = parse(row.acpArgs);
            const envData = parse(row.acpEnv);
            // The registered provider stores args as simple-array; preserve unusual comma-bearing args in the existing path for explicit review.
            if (Array.isArray(args) && args.some((arg) => String(arg).includes(','))) {
              pending.push({ agentId, reason: 'inline_acp_argument_format_requires_review' });
              continue;
            }
            await manager.query(
              'INSERT OR IGNORE INTO acp_provider_entity(id, name, command, args, envData, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
              [
                agentId,
                `${String(row.name ?? 'Agent')} (migrated ACP)`,
                row.acpCommand,
                Array.isArray(args) ? args.join(',') : null,
                envData ? JSON.stringify(envData) : null,
              ],
            );
            row.acpProviderId = agentId;
            await manager.query('UPDATE agent_entity SET acpProviderId = ? WHERE id = ? AND acpProviderId IS NULL', [agentId, agentId]);
          }
          const legacy = {
            executionStrategy: row.executionStrategy,
            decisionMode: row.decisionMode,
            decisionModelId: row.decisionModelId,
            decisionPolicy: parse(row.decisionPolicy),
            model: row.modelId ? { id: row.modelId } : null,
            acpProvider: row.acpProviderId ? { id: row.acpProviderId } : null,
            executionSequence: parse(row.executionSequence),
            fallbackModelIds: parse(row.fallbackModelIds),
            fallbackAcpProviderIds: parse(row.fallbackAcpProviderIds),
          } as CognitivePolicyAgentConfig;
          const policy = migrateLegacyComposition(legacy);
          await manager.query('UPDATE "agent_entity" SET "cognitivePolicy" = ? WHERE "id" = ? AND "cognitivePolicy" IS NULL', [
            JSON.stringify(policy),
            agentId,
          ]);
          migrated.push(agentId);
        } catch {
          pending.push({ agentId, reason: 'legacy_configuration_requires_review' });
        }
      }
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        COMPOSITION_MIGRATION_ID,
        JSON.stringify({
          version: 1,
          migrated,
          pending,
          preservedLegacyFields: true,
          notes: ['Configured engine references and shadow authority are preserved.', 'Explicit policy execution uses deterministic context compaction.'],
        }),
      ]);
    });
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [V0_PROJECT_BEHAVIOR_MIGRATION_ID])).length) return;
      await manager.query('UPDATE "agent_entity" SET "cognitivePolicy" = NULL WHERE "cognitivePolicy" IS NOT NULL');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        V0_PROJECT_BEHAVIOR_MIGRATION_ID,
        JSON.stringify({ kind: 'data-fix', owner: 'project-runtime-behaviors-v0', action: 'clear_agent_cognitive_policy' }),
      ]);
    });
  }
}
