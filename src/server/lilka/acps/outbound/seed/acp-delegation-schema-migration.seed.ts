import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
const MIGRATION = '202610170041-acp-native-delegation-receipts';
/** Existing SQLite stores do not use synchronize on boot. */
@Injectable()
export class AcpDelegationSchemaMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly db: DataSource) {}
  onModuleInit() { return this.run(); }
  run(): Promise<void> {
    return runSerializedTransaction(this.db, async manager => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await manager.query(`CREATE TABLE IF NOT EXISTS acp_delegation_invocation (id varchar PRIMARY KEY, projectId varchar NOT NULL REFERENCES project_entity(id) ON DELETE CASCADE, principalId varchar NOT NULL, runId varchar NOT NULL, callerId varchar NOT NULL, inputHash varchar NOT NULL, targets text NOT NULL DEFAULT '[]', state varchar NOT NULL, result text, resolutionAudit text, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
      await manager.query('CREATE TABLE IF NOT EXISTS acp_subagent_team_plan (leaderConversationId varchar PRIMARY KEY NOT NULL REFERENCES conversation_entity(id) ON DELETE CASCADE, plan text NOT NULL)');
      await manager.query('CREATE TABLE IF NOT EXISTS subagent_delivery_operation (id varchar PRIMARY KEY NOT NULL, callerConversationId varchar NOT NULL REFERENCES conversation_entity(id) ON DELETE CASCADE, subagentId varchar NOT NULL REFERENCES conversation_entity(id) ON DELETE CASCADE, principalId varchar NOT NULL, operationId varchar NOT NULL, inputHash varchar NOT NULL, receiptId varchar NOT NULL, ownerInstance varchar)');
      const columns = await manager.query('PRAGMA table_info(acp_delegation_invocation)');
      if (!columns.some((column: { name: string }) => column.name === 'attemptHistory')) await manager.query("ALTER TABLE acp_delegation_invocation ADD COLUMN attemptHistory text NOT NULL DEFAULT '[]'");
      if (!columns.some((column: { name: string }) => column.name === 'targets')) await manager.query("ALTER TABLE acp_delegation_invocation ADD COLUMN targets text NOT NULL DEFAULT '[]'");
      if (!columns.some((column: { name: string }) => column.name === 'resolutionAudit')) await manager.query('ALTER TABLE acp_delegation_invocation ADD COLUMN resolutionAudit text');
      await manager.query('CREATE INDEX IF NOT EXISTS IDX_acp_delegation_run_budget ON acp_delegation_invocation(projectId,principalId,runId,callerId)');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id,appliedAt,metadata) VALUES (?,CURRENT_TIMESTAMP,?)', [MIGRATION, JSON.stringify({ purpose: 'redacted ACP execution receipts; project-cascade; no action replay' })]);
    });
  }
}
