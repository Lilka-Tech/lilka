import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { behaviorAgentId } from '@/server/lilka/system-behaviors/application/services/behavior-prompt';

/** Project-owned resources must be retired through their own lifecycle first. */
const blockers = [
  ['agent_entity', 'scopeProjectId', 'Agente'],
  ['agency_entity', 'projectId', 'Agência'],
  ['mcp_entity', 'originProjectId', 'MCP'],
  ['trigger_entity', 'projectId', 'Trigger'],
  ['recording_entity', 'projectId', 'Gravação'],
  ['knowledge_lab_entity', 'projectId', 'Knowledge Lab'],
  ['task_entity', 'projectId', 'Task'],
  ['native_plugin', 'projectId', 'Plugin'],
  ['tools', 'projectId', 'Tool'],
  ['custom_tool_pack', 'projectId', 'Tool pack'],
] as const;

export async function assertProjectDeletionHasNoOwnedResources(manager: EntityManager, projectId: string): Promise<void> {
  const dependencies: string[] = [];
  const auxiliaryIds = await unreferencedBehaviorAgents(manager, projectId);
  for (const [table, ownerColumn, label] of blockers) {
    const metadata = manager.connection?.entityMetadatas.find((item) => item.tableName === table);
    if (!metadata) continue; // The module may be absent in a reduced application.
    const query = manager.getRepository(metadata.target).createQueryBuilder('resource').where(`resource.${ownerColumn} = :projectId`, { projectId });
    if (table === 'native_plugin') query.andWhere('resource.status != :removed', { removed: 'removed' });
    for (const resource of await query.getMany())
      if (!(table === 'agent_entity' && auxiliaryIds.includes(resource.id))) dependencies.push(`${label}: ${resource.name ?? resource.id} (${resource.id})`);
  }
  if (dependencies.length)
    throw new ConflictException(
      `O projeto possui recursos que precisam ser removidos pelo seu próprio fluxo antes da exclusão: ${dependencies.join('; ')}. Nenhum recurso foi alterado.`,
    );
}

/** Remove local project configuration; never traverse its workspace or Harness. */
export async function deleteProjectLocalMetadata(manager: EntityManager, projectId: string): Promise<void> {
  const metadata = manager.connection?.entityMetadatas ?? [];
  const auxiliaryIds = await unreferencedBehaviorAgents(manager, projectId);
  const agentMetadata = metadata.find((item) => item.tableName === 'agent_entity');
  if (agentMetadata) for (const id of auxiliaryIds) await manager.getRepository(agentMetadata.target).delete(id);
  if ((await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='behavior_prompt_history'")).length)
    await manager.query('DELETE FROM behavior_prompt_history WHERE projectId = ?', [projectId]);
  const revisionSets = metadata.find((item) => item.tableName === 'project_workspace_revision_set_entity');
  const revisions = metadata.find((item) => item.tableName === 'project_workspace_revision_entity');
  if (revisionSets && revisions) {
    const sets = await manager.getRepository(revisionSets.target).findBy({ projectId });
    for (const set of sets) await manager.getRepository(revisions.target).delete({ revisionSetId: set.id });
  }
  for (const table of [
    'knowledge_ingestion_job_entity',
    'knowledge_audit_event',
    'project_workspace_bundle_entity',
    'project_workspace_lineage_entity',
    'project_workspace_revision_set_entity',
    'project_workspace_promotion_entity',
    'project_sync_mapping_entity',
    'system_behavior_setting_entity',
    'harness_projection_state',
    'harness_trust_decision',
    'conversation_template_entity',
    'improvement_proposal_entity',
    'execution_trace_entity',
    'native_plugin_requirement',
  ]) {
    const entity = metadata.find((item) => item.tableName === table);
    if (entity) await manager.getRepository(entity.target).delete({ projectId });
  }
  // Removed plugin tombstones retain their original project provenance and
  // version history. The plugin service rejects
  // operations on removed tombstones with Plugin not found.
}

/** Fixed auxiliary agents are configuration, unless another executable resource uses them. */
async function unreferencedBehaviorAgents(manager: EntityManager, projectId: string): Promise<string[]> {
  const metadata = manager.connection?.entityMetadatas ?? [];
  const agentMetadata = metadata.find((item) => item.tableName === 'agent_entity');
  const behaviorMetadata = metadata.find((item) => item.tableName === 'system_behavior_setting_entity');
  if (!agentMetadata || !behaviorMetadata) return [];
  const rows = await manager.getRepository(behaviorMetadata.target).findBy({ projectId });
  const candidates = new Set(['context-compression', 'streaming-status'].map((key) => behaviorAgentId(projectId, key)));
  for (const row of rows) if (row.prompts?.__agentId) candidates.add(row.prompts.__agentId);
  const safe: string[] = [];
  for (const id of candidates) {
    const agent = await manager.getRepository(agentMetadata.target).findOneBy({ id, scopeProjectId: projectId, type: 'system' });
    if (!agent) continue;
    let referenced = false;
    for (const table of ['step_entity', 'trigger_entity']) {
      const relation = metadata.find((item) => item.tableName === table);
      if (relation && (await manager.getRepository(relation.target).countBy({ agentId: id }))) referenced = true;
    }
    if (!referenced) safe.push(id);
  }
  return safe;
}
