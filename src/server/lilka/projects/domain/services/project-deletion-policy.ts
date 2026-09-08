import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/** Project-owned resources must be retired through their own lifecycle first. */
const blockers = [
  ['agent_entity', 'scopeProjectId', 'Agente'],
  ['agency_entity', 'projectId', 'Agência'],
  ['skill_entity', 'originProjectId', 'Skill'],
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
  for (const [table, ownerColumn, label] of blockers) {
    const metadata = manager.connection?.entityMetadatas.find((item) => item.tableName === table);
    if (!metadata) continue; // The module may be absent in a reduced application.
    const query = manager.getRepository(metadata.target).createQueryBuilder('resource').where(`resource.${ownerColumn} = :projectId`, { projectId });
    if (table === 'native_plugin') query.andWhere('resource.status != :removed', { removed: 'removed' });
    for (const resource of await query.getMany()) dependencies.push(`${label}: ${resource.name ?? resource.id} (${resource.id})`);
  }
  if (dependencies.length)
    throw new ConflictException(
      `O projeto possui recursos que precisam ser removidos pelo seu próprio fluxo antes da exclusão: ${dependencies.join('; ')}. Nenhum recurso foi alterado.`,
    );
}

/** Remove local project configuration; never traverse its workspace or Harness. */
export async function deleteProjectLocalMetadata(manager: EntityManager, projectId: string): Promise<void> {
  const metadata = manager.connection?.entityMetadatas ?? [];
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
