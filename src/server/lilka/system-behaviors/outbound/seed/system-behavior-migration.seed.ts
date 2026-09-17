import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { applyBehaviorHookDefaults, resolveBehaviorHookSeed, shouldMigrateBehaviorHookHandlers } from '@/server/shared/prompts/behavior-hook-defaults';
import { BEHAVIOR_HOOK_KEYS, HOOKABLE_BEHAVIOR_KEYS, NATIVE_HOOK_CATALOG } from '@/server/shared/types/lifecycle-hook';
import { SYSTEM_BEHAVIOR_DEFINITIONS, type SystemBehaviorKey } from '@/server/shared/types/system-behavior';
import { behaviorAgentId } from '../../application/services/behavior-prompt';

@Injectable()
export class SystemBehaviorMigrationSeed implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(SystemBehaviorMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}
  async onModuleInit() {
    await this.addBehaviorMarkerColumns();
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query(
        `CREATE TABLE IF NOT EXISTS "system_behavior_setting_entity" ("id" varchar PRIMARY KEY NOT NULL, "behaviorKey" varchar NOT NULL, "projectId" varchar, "enabled" boolean NOT NULL, "prompts" text NOT NULL DEFAULT '{}', "defaultVersion" varchar NOT NULL, "customized" boolean NOT NULL DEFAULT 0, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')))`,
      );
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_system_behavior_scope" ON "system_behavior_setting_entity" ("behaviorKey", "projectId")');
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const migrationId = '202609010001-explicit-system-automation';
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])) as unknown[];
      if (applied.length) return;

      // Existing installations must become opt-in without depending on an
      // in-memory default. Later user choices are never overwritten because
      // this migration is recorded before returning.
      for (const key of ['memory-extraction', 'self-improvement']) {
        await manager.query(
          `INSERT OR IGNORE INTO system_behavior_setting_entity
           (id, behaviorKey, projectId, enabled, prompts, defaultVersion, customized)
           VALUES (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))), ?, NULL, 0, '{}', ?, 0)`,
          [key, `${key}/v1`],
        );
      }
      await manager.query(
        `UPDATE trigger_entity SET isActive = 0
         WHERE type = 'cron' AND isActive = 1 AND agencyId IN
           (SELECT id FROM agency_entity WHERE name IN ('Memory Extraction', 'Self Improvement'))`,
      );
      const orphaned = (await manager.query(
        `SELECT id FROM trigger_entity
         WHERE projectId IS NULL AND isActive = 0 AND type = 'cron'
           AND (agencyId IN (SELECT id FROM agency_entity WHERE name IN ('Memory Extraction', 'Self Improvement'))
             OR name IN ('Memory Extraction (daily)', 'Self Improvement (daily)'))`,
      )) as Array<{ id: string }>;
      if (orphaned.length)
        this.logger.warn(`removing paused canonical projectless triggers count=${orphaned.length} ids=${orphaned.map((row) => row.id).join(',')}`);
      await manager.query(
        `DELETE FROM trigger_entity
         WHERE projectId IS NULL AND isActive = 0 AND type = 'cron'
           AND (agencyId IN (SELECT id FROM agency_entity WHERE name IN ('Memory Extraction', 'Self Improvement'))
             OR name IN ('Memory Extraction (daily)', 'Self Improvement (daily)'))`,
      );
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        migrationId,
        JSON.stringify({ kind: 'data-fix', owner: 'explicit-system-automation' }),
      ]);
    });
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const migrationId = '20260908-project-owned-behaviors-v1';
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])).length) return;
      const projects: Array<{ id: string }> = await manager.query('SELECT id FROM project_entity');
      const rows: Array<{ behaviorKey: SystemBehaviorKey; projectId: string | null; enabled: number; prompts: string; customized: number }> =
        await manager.query('SELECT * FROM system_behavior_setting_entity ORDER BY updatedAt ASC, id ASC');
      await manager.query('CREATE TABLE IF NOT EXISTS behavior_legacy_backup (migrationId TEXT PRIMARY KEY, data TEXT NOT NULL)');
      await manager.query('INSERT INTO behavior_legacy_backup(migrationId,data) VALUES (?,?)', [migrationId, JSON.stringify(rows)]);
      for (const project of projects)
        for (const [key, definition] of Object.entries(SYSTEM_BEHAVIOR_DEFINITIONS)) {
          const global = rows.filter((row) => row.behaviorKey === key && !row.projectId).at(-1);
          const local = rows.find((row) => row.behaviorKey === key && row.projectId === project.id);
          const enabled =
            key === 'context-compression' && global?.enabled === 0 ? false : Boolean(local?.enabled ?? global?.enabled ?? definition.defaultEnabled);
          const prompts = { ...definition.defaultPrompts, ...JSON.parse(global?.prompts ?? '{}'), ...JSON.parse(local?.prompts ?? '{}') };
          await manager.query('DELETE FROM system_behavior_setting_entity WHERE behaviorKey = ? AND projectId = ?', [key, project.id]);
          await manager.query(
            'INSERT INTO system_behavior_setting_entity(id,behaviorKey,projectId,enabled,prompts,defaultVersion,customized) VALUES (?,?,?,?,?,?,?)',
            [randomUUID(), key, project.id, enabled ? 1 : 0, JSON.stringify(prompts), definition.defaultVersion, local?.customized ?? global?.customized ?? 0],
          );
        }
      await manager.query('DELETE FROM system_behavior_setting_entity WHERE projectId IS NULL');
      await manager.query('INSERT INTO lilka_schema_migration(id,appliedAt,metadata) VALUES (?,CURRENT_TIMESTAMP,?)', [
        migrationId,
        JSON.stringify({ projectCount: projects.length }),
      ]);
    });
    await this.migrateAgentlessBehaviors();
    await this.localizeOwnedDisplayDefaults();
    await this.ensureBehaviorHookBindings();
    await this.migrateBehaviorHookDefaultPrompts();
    await this.migrateBehaviorHookDefaultsV2();
    await this.migrateBehaviorHookDefaultsV3();
    await this.migrateSessionContextDirectReadV4();
    await this.migrateConversationSessionContextColumn();
    await this.migrateChronicleHookBindings();
    await this.deactivateLegacyChronicleCronTriggers();
  }

  async ensureBehaviorHookBindings() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const migrationId = '20260914-behavior-hook-bindings-v1';
      await manager.query(
        `CREATE TABLE IF NOT EXISTS "behavior_hook_binding_entity" (
          "id" varchar PRIMARY KEY NOT NULL,
          "projectId" varchar NOT NULL,
          "behaviorKey" varchar NOT NULL,
          "event" varchar NOT NULL,
          "kind" varchar NOT NULL DEFAULT 'native',
          "nativeKey" varchar,
          "name" varchar NOT NULL,
          "description" text NOT NULL DEFAULT '',
          "enabled" boolean NOT NULL DEFAULT 0,
          "matcher" varchar,
          "handlers" text NOT NULL DEFAULT '[]',
          "cronExpression" varchar,
          "timezone" varchar,
          "sortOrder" integer NOT NULL DEFAULT 0,
          "createdAt" datetime NOT NULL DEFAULT (datetime('now')),
          "updatedAt" datetime NOT NULL DEFAULT (datetime('now'))
        )`,
      );
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS "UQ_behavior_hook_native" ON "behavior_hook_binding_entity" ("projectId", "behaviorKey", "nativeKey") WHERE "nativeKey" IS NOT NULL',
      );
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])).length) return;
      const projects: Array<{ id: string }> = await manager.query('SELECT id FROM project_entity');
      const repo = manager.getRepository(BehaviorHookBindingEntity);
      for (const project of projects) {
        for (const behaviorKey of BEHAVIOR_HOOK_KEYS) {
          for (const [index, native] of NATIVE_HOOK_CATALOG.entries()) {
            if (behaviorKey === 'session-context' && native.event !== 'SessionStart') continue;
            const existing = await repo.findOne({ where: { projectId: project.id, behaviorKey, nativeKey: native.nativeKey } });
            if (existing) continue;
            const seed = resolveBehaviorHookSeed({
              behaviorKey,
              nativeKey: native.nativeKey,
              event: native.event,
              kind: 'native',
            });
            await repo.save(
              repo.create({
                id: randomUUID(),
                projectId: project.id,
                behaviorKey,
                event: native.event,
                kind: 'native',
                nativeKey: native.nativeKey,
                name: native.name,
                description: native.description,
                enabled: seed.enabled,
                matcher: null,
                handlers: seed.handlers,
                cronExpression: seed.cronExpression,
                timezone: seed.timezone,
                sortOrder: index,
              }),
            );
          }
        }
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        migrationId,
        JSON.stringify({ projectCount: projects.length }),
      ]);
    });
  }

  /**
   * Compression and activity-message behaviors are no longer backed by conversable agents.
   * For each project, copy the backing agent's systemPrompt into the settings row, remove the
   * agent from the project's linkedAgentIds, then delete the orphaned agent row. Idempotent.
   */
  async migrateAgentlessBehaviors() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const migrationId = '20260910-agentless-behaviors-v1';
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])).length) return;
      const projects: Array<{ id: string }> = await manager.query('SELECT id FROM project_entity');
      const agents = manager.getRepository(AgentEntity);
      const settings = manager.getRepository(SystemBehaviorSettingEntity);
      const projectsRepo = manager.getRepository(ProjectEntity);
      for (const project of projects) {
        for (const key of ['context-compression', 'streaming-status'] as const) {
          const agentId = behaviorAgentId(project.id, key);
          const agent = await agents.findOne({ where: { id: agentId as never } });
          const agentPrompt = (agent?.systemPrompt ?? '').trim();
          const row = await settings.findOne({ where: { projectId: project.id as never, behaviorKey: key } });
          if (!row && !agent) continue;
          const prompts = { ...(row?.prompts ?? {}) } as Record<string, string>;
          // Promote the effective prompt to the authoritative `systemPrompt` field. The backing
          // agent (if any) wins; otherwise preserve a real customization. A stored systemPrompt that
          // merely equals the shipped default must not mask a legacy `conversation` customization
          // (older migrations spread the default into the row).
          const defaultSystem = (SYSTEM_BEHAVIOR_DEFINITIONS[key].defaultPrompts.systemPrompt ?? '').trim();
          const storedSystem = (prompts.systemPrompt ?? '').trim();
          const customSystem = storedSystem && storedSystem !== defaultSystem ? storedSystem : '';
          const legacy = key === 'context-compression' ? (prompts.conversation ?? '').trim() : '';
          const customLegacy = legacy && legacy !== defaultSystem ? legacy : '';
          const effective = agentPrompt || customSystem || (prompts.prompt ?? '').trim() || customLegacy || storedSystem || legacy;
          if (effective) prompts.systemPrompt = effective;
          // Drop the legacy mirror keys now owned by the settings row.
          delete prompts.prompt;
          for (const legacyKey of ['conversation', 'preflight', 'toolCalls', '__agentId']) delete prompts[legacyKey];
          if (row) {
            await settings.update(row.id, { prompts });
          } else {
            await settings.save(
              settings.create({
                projectId: project.id,
                behaviorKey: key,
                enabled: SYSTEM_BEHAVIOR_DEFINITIONS[key].defaultEnabled,
                prompts,
                defaultVersion: SYSTEM_BEHAVIOR_DEFINITIONS[key].defaultVersion,
                customized: Boolean(effective),
              }),
            );
          }
          if (agent) {
            const projectRow = await projectsRepo.findOneBy({ id: project.id as never });
            if (projectRow) {
              const linkedAgentIds = (projectRow.linkedAgentIds ?? []).filter((id) => id !== agentId);
              if (linkedAgentIds.length !== (projectRow.linkedAgentIds ?? []).length) await projectsRepo.update(project.id, { linkedAgentIds });
            }
            await agents.delete({ id: agentId as never });
            this.logger.warn(`removed backing behavior agent projectId=${project.id} key=${key} agentId=${agentId}`);
          }
        }
      }
      await manager.query('INSERT INTO lilka_schema_migration(id,appliedAt,metadata) VALUES (?,CURRENT_TIMESTAMP,?)', [
        migrationId,
        JSON.stringify({ projectCount: projects.length }),
      ]);
    });
  }

  /**
   * Idempotently add the rename-proof `behaviorKey` marker column to the agent, agency, and
   * trigger tables, plus filtering indexes. SQLite cannot add columns conditionally, so each ALTER
   * is guarded by PRAGMA table_info. Safe to run on every bootstrap.
   */
  async addBehaviorMarkerColumns() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const hasColumn = async (table: string, column: string): Promise<boolean> => {
        const columns = (await manager.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>;
        return columns.length > 0 && columns.some((row) => row.name === column);
      };
      for (const table of ['agent_entity', 'agency_entity', 'trigger_entity']) {
        const columns = (await manager.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>;
        if (columns.length === 0) continue; // table not yet created by synchronize; entity carries the column
        if (!(await hasColumn(table, 'behaviorKey'))) {
          await manager.query(`ALTER TABLE "${table}" ADD COLUMN "behaviorKey" varchar`);
        }
        await manager.query(`CREATE INDEX IF NOT EXISTS "IDX_${table}_behaviorKey" ON "${table}" ("behaviorKey")`);
      }
    });
  }

  async migrateBehaviorHookDefaultPrompts() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const migrationId = '20260914-behavior-hook-default-prompts-v1';
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])).length) return;
      const repo = manager.getRepository(BehaviorHookBindingEntity);
      const rows = await repo.find({ where: { kind: 'native' } });
      let updated = 0;
      for (const row of rows) {
        if (!row.nativeKey || !shouldMigrateBehaviorHookHandlers(row.behaviorKey, row.nativeKey, row.handlers)) continue;
        const seed = resolveBehaviorHookSeed({
          behaviorKey: row.behaviorKey,
          nativeKey: row.nativeKey,
          event: row.event,
          kind: row.kind,
        });
        row.handlers = applyBehaviorHookDefaults({ ...row, nativeKey: row.nativeKey }, { force: true });
        row.matcher = null;
        if (!row.cronExpression && seed.cronExpression) row.cronExpression = seed.cronExpression;
        if (!row.timezone && seed.timezone) row.timezone = seed.timezone;
        await repo.save(row);
        updated += 1;
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        migrationId,
        JSON.stringify({ updated }),
      ]);
      if (updated) this.logger.info({ updated }, 'Seeded default behavior hook prompts');
    });
  }

  async migrateBehaviorHookDefaultsV2() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const migrationId = '20260914-behavior-hook-defaults-v2';
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])).length) return;
      const repo = manager.getRepository(BehaviorHookBindingEntity);
      const rows = await repo.find({ where: { kind: 'native' } });
      let updated = 0;
      for (const row of rows) {
        if (!row.nativeKey) continue;
        const seed = resolveBehaviorHookSeed({
          behaviorKey: row.behaviorKey,
          nativeKey: row.nativeKey,
          event: row.event,
          kind: row.kind,
        });
        row.handlers = applyBehaviorHookDefaults({ ...row, nativeKey: row.nativeKey }, { force: true });
        if (seed.enabled) row.enabled = true;
        if (seed.matcher) row.matcher = seed.matcher;
        if (!row.cronExpression && seed.cronExpression) row.cronExpression = seed.cronExpression;
        await repo.save(row);
        updated += 1;
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        migrationId,
        JSON.stringify({ updated }),
      ]);
      if (updated) this.logger.info({ updated }, 'Migrated behavior hooks to command-only defaults v2');
    });
  }

  async migrateBehaviorHookDefaultsV3() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const migrationId = '20260914-behavior-hook-defaults-v3';
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])).length) return;
      const repo = manager.getRepository(BehaviorHookBindingEntity);
      const rows = await repo.find({ where: { kind: 'native' } });
      let updated = 0;
      for (const row of rows) {
        if (!row.nativeKey) continue;
        if (!shouldMigrateBehaviorHookHandlers(row.behaviorKey, row.nativeKey, row.handlers)) continue;
        const seed = resolveBehaviorHookSeed({
          behaviorKey: row.behaviorKey,
          nativeKey: row.nativeKey,
          event: row.event,
          kind: row.kind,
        });
        row.handlers = applyBehaviorHookDefaults({ ...row, nativeKey: row.nativeKey }, { force: true });
        if (!row.cronExpression && seed.cronExpression) row.cronExpression = seed.cronExpression;
        await repo.save(row);
        updated += 1;
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        migrationId,
        JSON.stringify({ updated }),
      ]);
      if (updated) this.logger.info({ updated }, 'Migrated behavior hooks to direct agency handlers v3');
    });
  }

  async migrateChronicleHookBindings() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const migrationId = '20260914-chronicle-hook-bindings-v1';
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])).length) return;
      const projects: Array<{ id: string }> = await manager.query('SELECT id FROM project_entity');
      const repo = manager.getRepository(BehaviorHookBindingEntity);
      let created = 0;
      for (const project of projects) {
        for (const [index, native] of NATIVE_HOOK_CATALOG.entries()) {
          if (native.uiOnly) continue;
          const existing = await repo.findOne({ where: { projectId: project.id, behaviorKey: 'chronicle', nativeKey: native.nativeKey } });
          if (existing) continue;
          const seed = resolveBehaviorHookSeed({
            behaviorKey: 'chronicle',
            nativeKey: native.nativeKey,
            event: native.event,
            kind: 'native',
          });
          await repo.save(
            repo.create({
              id: randomUUID(),
              projectId: project.id,
              behaviorKey: 'chronicle',
              event: native.event,
              kind: 'native',
              nativeKey: native.nativeKey,
              name: native.name,
              description: native.description,
              enabled: seed.enabled,
              matcher: seed.matcher ?? null,
              handlers: seed.handlers,
              cronExpression: seed.cronExpression,
              timezone: seed.timezone,
              sortOrder: index,
            }),
          );
          created += 1;
        }
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        migrationId,
        JSON.stringify({ created }),
      ]);
      if (created) this.logger.info({ created }, 'Seeded chronicle behavior hook bindings');
    });
  }

  async migrateSessionContextDirectReadV4() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const migrationId = '20260914-session-context-direct-read-v4';
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])).length) return;
      const repo = manager.getRepository(BehaviorHookBindingEntity);
      const rows = await repo.find({ where: { behaviorKey: 'session-context', kind: 'native' } });
      let updated = 0;
      for (const row of rows) {
        if (!shouldMigrateBehaviorHookHandlers(row.behaviorKey, row.nativeKey, row.handlers)) continue;
        row.handlers = applyBehaviorHookDefaults({ ...row, nativeKey: row.nativeKey }, { force: true });
        await repo.save(row);
        updated += 1;
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        migrationId,
        JSON.stringify({ updated }),
      ]);
      if (updated) this.logger.info({ updated }, 'Migrated session context hooks to direct AGENTS.md read');
    });
  }

  async deactivateLegacyChronicleCronTriggers() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const migrationId = '20260914-deactivate-chronicle-legacy-cron-v1';
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])).length) return;
      await manager.query(
        `UPDATE trigger_entity SET isActive = 0
         WHERE type = 'cron' AND behaviorKey = 'chronicle'
           AND projectId IN (
             SELECT projectId FROM behavior_hook_binding_entity
             WHERE behaviorKey = 'chronicle' AND nativeKey = 'codex.cron' AND enabled = 1
           )`,
      );
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        migrationId,
        JSON.stringify({ kind: 'data-fix' }),
      ]);
    });
  }

  async migrateConversationSessionContextColumn() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("conversation_entity")')) as Array<{ name: string }>;
      if (columns.length === 0) return;

      let addedSessionContext = false;
      let addedSessionContextCwd = false;
      if (!columns.some((column) => column.name === 'sessionContext')) {
        await manager.query('ALTER TABLE "conversation_entity" ADD COLUMN "sessionContext" text');
        addedSessionContext = true;
      }
      if (!columns.some((column) => column.name === 'sessionContextCwd')) {
        await manager.query('ALTER TABLE "conversation_entity" ADD COLUMN "sessionContextCwd" text');
        addedSessionContextCwd = true;
      }

      for (const migrationId of ['20260914-conversation-session-context-v1', '20260914-conversation-session-context-cwd-v2']) {
        if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])).length) continue;
        await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
          migrationId,
          JSON.stringify({
            columns: ['sessionContext', 'sessionContextCwd'],
            addedSessionContext,
            addedSessionContextCwd,
          }),
        ]);
      }

      if (addedSessionContext || addedSessionContextCwd) {
        this.logger.info({ addedSessionContext, addedSessionContextCwd }, 'Repaired conversation session context columns');
      }
    });
  }

  async localizeOwnedDisplayDefaults() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const legacy: Record<string, string> = {
        connecting: 'Preparando o contexto\nConectando ao modelo\nOrganizando a conversa',
        compacting: 'Compactando o contexto\nResumindo o histórico\nLiberando espaço para continuar',
        reasoning: 'Analisando a solicitação\nConectando os pontos\nPensando nos detalhes',
        toolCalling: 'Executando {tool}\nConsultando {tool}\nTrabalhando com {tool}',
        generating: 'Construindo a resposta\nOrganizando as ideias\nFinalizando a resposta',
      };
      const rows: Array<{ id: string; prompts: string }> = await manager.query(
        "SELECT id, prompts FROM system_behavior_setting_entity WHERE behaviorKey = 'streaming-status'",
      );
      for (const row of rows) {
        const prompts = JSON.parse(row.prompts);
        let changed = false;
        for (const [key, value] of Object.entries(legacy))
          if (prompts[key] === value) {
            prompts[key] = SYSTEM_BEHAVIOR_DEFINITIONS['streaming-status'].defaultPrompts[key];
            changed = true;
          }
        if (changed) await manager.query('UPDATE system_behavior_setting_entity SET prompts = ? WHERE id = ?', [JSON.stringify(prompts), row.id]);
      }
    });
  }
}
