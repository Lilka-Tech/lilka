import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { SYSTEM_BEHAVIOR_DEFINITIONS, type SystemBehaviorKey } from '@/server/shared/types/system-behavior';
import { behaviorAgentId } from '../../application/services/behavior-prompt';

@Injectable()
export class SystemBehaviorMigrationSeed implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(SystemBehaviorMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}
  async onModuleInit() {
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
    await this.localizeOwnedDisplayDefaults();
  }

  async localizeOwnedDisplayDefaults() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const projects: Array<{ id: string }> = await manager.query('SELECT id FROM project_entity');
      for (const project of projects) {
        for (const key of ['context-compression', 'streaming-status']) {
          await manager.query('UPDATE agent_entity SET description = ? WHERE id = ? AND description = ?', [
            `Fixed project helper agent: ${key}. Runs without tools or recursive automations.`,
            behaviorAgentId(project.id, key),
            `Agente auxiliar fixo do projeto: ${key}. Execução sem ferramentas ou automações recursivas.`,
          ]);
        }
        await manager.query('UPDATE agency_entity SET description = ? WHERE id = ? AND description = ?', [
          'Default title generation agency. Configure its triggers in the Harness.',
          behaviorAgentId(project.id, 'title-agency'),
          'Agência default de geração de título. Configure seus triggers no Harness.',
        ]);
      }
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

  async ensureTitleAgencies() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      // Scope and trigger activation are retained; no conversation is executed during migration.
      const agents = await manager.getRepository(AgentEntity).find({ where: { name: 'Conversation Titler' } });
      for (const agent of agents) {
        if (!agent.scopeProjectId) {
          const home = await manager.getRepository(ProjectEntity).findOneBy({ localFolderPath: homedir() });
          if (!home) continue;
          agent.scopeProjectId = home.id as AgentEntity['scopeProjectId'];
          await manager.getRepository(AgentEntity).update(agent.id, { scopeProjectId: agent.scopeProjectId });
        }
        const projectId = agent.scopeProjectId!;
        const stableAgencyId = behaviorAgentId(projectId, 'title-agency') as AgencyEntity['id'];
        const agencies = manager.getRepository(AgencyEntity);
        let agency = await agencies.findOne({ where: { id: stableAgencyId, projectId } });
        if (!agency) {
          agency = await agencies.save(
            agencies.create({
              id: stableAgencyId,
              projectId,
              name: 'Conversation Titles',
              description: 'Default title generation agency. Configure its triggers in the Harness.',
            }),
          );
          const steps = manager.getRepository(StepEntity);
          const final = await steps.save(steps.create({ agencyId: agency.id, name: 'Finish', stepKind: 'final' }));
          const entry = await steps.save(
            steps.create({
              agencyId: agency.id,
              agentId: agent.id,
              name: 'Generate title',
              description: 'Use a conversa exata recebida no evento. Atualize o título uma única vez.',
              allowedNextStepIds: [final.id],
            }),
          );
          await agencies.update(agency.id, { entryStepId: entry.id });
        }
        const projects = manager.getRepository(ProjectEntity);
        const project = await projects.findOneByOrFail({ id: projectId });
        await projects.update(project.id, {
          linkedAgencyIds: [...new Set([...(project.linkedAgencyIds ?? []), agency.id])],
          linkedAgentIds: [...new Set([...(project.linkedAgentIds ?? []), agent.id])],
        });
        const setting = await manager.query('SELECT enabled FROM system_behavior_setting_entity WHERE projectId = ? AND behaviorKey = ?', [
          projectId,
          'conversation-title',
        ]);
        const wasEnabled = setting[0]?.enabled === 1;
        await manager
          .getRepository(TriggerEntity)
          .update({ projectId, agentId: agent.id }, { agencyId: agency.id, agentId: null, ...(!wasEnabled ? { isActive: false } : {}) });
      }
    });
  }
}
