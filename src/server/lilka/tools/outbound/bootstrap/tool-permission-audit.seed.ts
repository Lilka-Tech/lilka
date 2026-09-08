import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import { isToolPermissionSelectable, NON_SELECTABLE_TOOL_NAMES } from '../../domain/services/capability-permission-policy.helpers';

/** Runs after registry bootstrap. Quarantines only demonstrably invalid legacy
 * associations; temporarily unavailable definitions/statuses retain ownership. */
@Injectable()
export class ToolPermissionAuditSeed {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly registry: ToolRegistryContract,
  ) {}

  async audit(): Promise<{ quarantined: number }> {
    return runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query(
        'CREATE TABLE IF NOT EXISTS lilka_tool_permission_quarantine (permissionId varchar PRIMARY KEY NOT NULL, reason text NOT NULL, originalRow text NOT NULL, quarantinedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)',
      );
      const rows = await manager.query(`SELECT p.*, a.id AS ownerId, a.scopeProjectId AS ownerProjectId,
        t.id AS targetId, t.kind AS toolKind, t.projectId AS toolProjectId, t.executor AS toolExecutor,
        t.runtimeName AS toolRuntimeName, t.name AS toolName, t.source AS toolSource
        FROM tool_call_permission p LEFT JOIN agent_entity a ON a.id=p.agentId
        LEFT JOIN tools t ON t.id=p.toolId WHERE p.kind='tool'`);
      let quarantined = 0;
      for (const row of rows) {
        let reason: string | null = null;
        if (!row.ownerId) reason = 'missing-agent';
        else if (!row.targetId) reason = 'missing-tool';
        else if (row.toolKind === 'custom') {
          if (!row.toolProjectId || !row.toolExecutor || !row.toolRuntimeName) reason = 'incomplete-custom-tool';
          else if (!row.ownerProjectId || row.ownerProjectId !== row.toolProjectId) reason = 'foreign-project-tool';
        } else {
          const definition = this.registry.get(row.toolName);
          if (NON_SELECTABLE_TOOL_NAMES.has(row.toolName) || row.toolSource === 'instruction' || (definition && !isToolPermissionSelectable(true, definition)))
            reason = 'automatic-tool';
        }
        if (!reason) continue;
        const original = { id: row.id, agentId: row.agentId, kind: row.kind, toolId: row.toolId, mcpId: row.mcpId ?? null, skillId: row.skillId ?? null };
        await manager.query('INSERT OR IGNORE INTO lilka_tool_permission_quarantine(permissionId,reason,originalRow) VALUES (?,?,?)', [
          row.id,
          reason,
          JSON.stringify(original),
        ]);
        await manager.query('DELETE FROM tool_call_permission WHERE id=?', [row.id]);
        quarantined++;
      }
      return { quarantined };
    });
  }
}
