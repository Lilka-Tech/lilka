import type { EntityManager } from 'typeorm';
import type { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';

/**
 * Side effects that must run *after* the deletion transaction commits, because
 * they touch resources outside the database (files on disk, scheduler runtime,
 * live MCP connections) and must not run if the transaction rolls back.
 */
export interface ProjectDeletionSideEffects {
  /** Recording rows whose backing files still need to be removed from disk. */
  recordings: Array<{ projectId: string; filename: string }>;
  /** Trigger rows whose scheduler/watcher runtime must be torn down. */
  triggers: TriggerEntity[];
  /** MCP ids whose live connection must be disconnected. */
  mcpIds: string[];
}

/**
 * Project-owned resources cascade-deleted with the project, listed in
 * dependency order so that referencing rows (triggers, steps, tasks) are
 * removed before the agents/agencies they point at.
 */
const cascade = [
  ['trigger_entity', 'projectId'],
  ['task_entity', 'projectId'],
  ['step_entity', null], // Removed via their owning agency; handled explicitly below.
  ['recording_entity', 'projectId'],
  ['knowledge_lab_entity', 'projectId'],
  ['native_plugin', 'projectId'],
  ['custom_tool_pack', 'projectId'],
  ['tools', 'projectId'],
  ['mcp_entity', 'originProjectId'],
  ['agency_entity', 'projectId'],
  ['agent_entity', 'scopeProjectId'],
] as const;

function tableExists(manager: EntityManager, table: string): boolean {
  return !!manager.connection?.entityMetadatas.find((item) => item.tableName === table);
}

function metadataFor(manager: EntityManager, table: string) {
  return manager.connection?.entityMetadatas.find((item) => item.tableName === table);
}

function hasColumn(metadata: ReturnType<typeof metadataFor>, name: string): boolean {
  return Boolean(metadata?.columns?.some((column) => column.propertyName === name || column.databaseName === name));
}

/**
 * Cascade-delete every resource a project owns, inside the caller's transaction,
 * and return the side effects that must fire once the transaction commits.
 *
 * Ownership is deliberate teardown: guards that normally protect a single
 * resource from being deleted while referenced elsewhere (system/history
 * triggers, agents used by steps, plugin-projected MCPs) do not apply here
 * because the whole project and all of its resources are going away together.
 */
export async function cascadeDeleteProjectOwnedResources(manager: EntityManager, projectId: string): Promise<ProjectDeletionSideEffects> {
  const sideEffects = await collectDeletionSideEffects(manager, projectId);
  await deleteOwnedHooks(manager, projectId);
  await deleteOwnedAgencySteps(manager, projectId);
  await detachNonCascadingReferences(manager, projectId);
  await deleteCascadeRows(manager, projectId);
  return sideEffects;
}

async function collectDeletionSideEffects(manager: EntityManager, projectId: string): Promise<ProjectDeletionSideEffects> {
  const sideEffects: ProjectDeletionSideEffects = { recordings: [], triggers: [], mcpIds: [] };
  // Collect side effects before deleting the rows they describe.
  if (tableExists(manager, 'trigger_entity')) {
    const metadata = metadataFor(manager, 'trigger_entity');
    if (metadata) sideEffects.triggers = await manager.getRepository<TriggerEntity>(metadata.target).find({ where: { projectId } });
  }
  if (tableExists(manager, 'recording_entity')) {
    const metadata = metadataFor(manager, 'recording_entity');
    if (metadata) {
      const rows = await manager.getRepository(metadata.target).find({ where: { projectId } });
      sideEffects.recordings = rows
        .filter((row) => typeof row.filename === 'string' && row.filename.length > 0)
        .map((row) => ({ projectId, filename: row.filename as string }));
    }
  }
  if (tableExists(manager, 'mcp_entity')) {
    const metadata = metadataFor(manager, 'mcp_entity');
    if (metadata) {
      const rows = await manager.getRepository(metadata.target).find({ where: { originProjectId: projectId } });
      sideEffects.mcpIds = rows.map((row) => row.id as string);
    }
  }

  return sideEffects;
}

async function deleteOwnedHooks(manager: EntityManager, projectId: string): Promise<void> {
  const metadata = manager.connection?.entityMetadatas ?? [];
  const hookDefinitions = metadata.find((item) => item.tableName === 'hook_definition_entity');
  const hookActions = metadata.find((item) => item.tableName === 'hook_action_entity');
  if (hookDefinitions) {
    const agentEntity = metadata.find((item) => item.tableName === 'agent_entity');
    const agents = agentEntity ? await manager.getRepository(agentEntity.target).findBy({ scopeProjectId: projectId }) : [];
    const ownerIds = [projectId, ...agents.map((agent) => agent.id as string)];
    const definitions = await manager
      .getRepository(hookDefinitions.target)
      .createQueryBuilder('hook')
      .where('(hook.ownerType = :project AND hook.ownerId = :projectId) OR (hook.ownerType = :agent AND hook.ownerId IN (:...agentIds))', {
        project: 'project',
        projectId,
        agent: 'agent',
        agentIds: ownerIds,
      })
      .getMany();
    if (definitions.length) {
      const ids = definitions.map((definition) => definition.id as string);
      if (hookActions) await manager.getRepository(hookActions.target).createQueryBuilder().delete().where('hookDefinitionId IN (:...ids)', { ids }).execute();
      await manager.getRepository(hookDefinitions.target).delete(ids);
    }
  }
}

async function deleteOwnedAgencySteps(manager: EntityManager, projectId: string): Promise<void> {
  // Remove steps of every agency owned by the project first. Steps have a
  // NOT NULL agencyId with ON DELETE CASCADE, but we delete them explicitly to
  // clear self-referential parentId links (ON DELETE NO ACTION) and steps whose
  // subAgencyId points at an agency being removed.
  if (tableExists(manager, 'step_entity') && tableExists(manager, 'agency_entity')) {
    const agencyMetadata = metadataFor(manager, 'agency_entity');
    const stepMetadata = metadataFor(manager, 'step_entity');
    if (agencyMetadata && stepMetadata) {
      const agencies = await manager.getRepository(agencyMetadata.target).find({ where: { projectId } });
      const agencyIds = agencies.map((agency) => (agency as { id: string }).id);
      if (agencyIds.length) {
        const stepRepo = manager.getRepository(stepMetadata.target);
        if (hasColumn(stepMetadata, 'parentId')) {
          const steps = await stepRepo
            .createQueryBuilder('step')
            .select('step.id', 'id')
            .where('step.agencyId IN (:...ids) OR step.subAgencyId IN (:...ids)', { ids: agencyIds })
            .getRawMany<{ id: string }>();
          const stepIds = steps.map((step) => step.id);
          if (stepIds.length) {
            await stepRepo
              .createQueryBuilder()
              .update()
              .set({ parentId: null })
              .where('id IN (:...stepIds) OR parentId IN (:...stepIds)', { stepIds })
              .execute();
          }
        }
        await stepRepo.createQueryBuilder().delete().where('agencyId IN (:...ids)', { ids: agencyIds }).execute();
        await stepRepo.createQueryBuilder().delete().where('subAgencyId IN (:...ids)', { ids: agencyIds }).execute();
      }
    }
  }
}

/**
 * Clear SQLite ON DELETE NO ACTION foreign keys before cascade-deleting
 * project-owned agencies and agents so deletion never fails with
 * SQLITE_CONSTRAINT regardless of row deletion order or cross-scope links.
 */
async function detachNonCascadingReferences(manager: EntityManager, projectId: string): Promise<void> {
  if (tableExists(manager, 'agency_entity')) {
    const agencyMetadata = metadataFor(manager, 'agency_entity');
    if (agencyMetadata) {
      const agencyRepo = manager.getRepository(agencyMetadata.target);
      const agencies = await agencyRepo.find({ where: { projectId } });
      const agencyIds = agencies.map((agency) => (agency as { id: string }).id);
      if (agencyIds.length) {
        if (tableExists(manager, 'filesystem_watcher_entity')) {
          const watcherMetadata = metadataFor(manager, 'filesystem_watcher_entity');
          if (watcherMetadata) {
            await manager.getRepository(watcherMetadata.target).createQueryBuilder().delete().where('agencyId IN (:...ids)', { ids: agencyIds }).execute();
          }
        }
        if (hasColumn(agencyMetadata, 'parentAgencyId')) {
          await agencyRepo
            .createQueryBuilder()
            .update()
            .set({ parentAgencyId: null })
            .where('projectId = :projectId OR parentAgencyId IN (:...ids)', { projectId, ids: agencyIds })
            .execute();
        }
      }
    }
  }

  if (tableExists(manager, 'step_entity') && tableExists(manager, 'agent_entity')) {
    const agentMetadata = metadataFor(manager, 'agent_entity');
    const stepMetadata = metadataFor(manager, 'step_entity');
    if (agentMetadata && stepMetadata && hasColumn(stepMetadata, 'agentId')) {
      const agents = await manager.getRepository(agentMetadata.target).find({ where: { scopeProjectId: projectId } });
      const agentIds = agents.map((agent) => (agent as { id: string }).id);
      if (agentIds.length) {
        await manager
          .getRepository(stepMetadata.target)
          .createQueryBuilder()
          .update()
          .set({ agentId: null })
          .where('agentId IN (:...ids)', { ids: agentIds })
          .execute();
      }
    }
  }
}

async function deleteCascadeRows(manager: EntityManager, projectId: string): Promise<void> {
  for (const [table, ownerColumn] of cascade) {
    if (!ownerColumn) continue; // step_entity is handled explicitly above.
    if (!tableExists(manager, table)) continue; // The module may be absent in a reduced application.
    const metadata = metadataFor(manager, table);
    if (!metadata) continue;
    await manager.getRepository(metadata.target).createQueryBuilder().delete().where(`${ownerColumn} = :projectId`, { projectId }).execute();
  }
}

/** Remove local project configuration; never traverse its workspace or Harness. */
export async function deleteProjectLocalMetadata(manager: EntityManager, projectId: string): Promise<void> {
  const metadata = manager.connection?.entityMetadatas ?? [];
  if (tableExists(manager, 'execution_trace_entity')) {
    for (const [table, owner] of [
      ['trace_event_entity', 'traceId'],
      ['response_part_batch_entity', 'executionId'],
      ['context_snapshot_entity', 'traceId'],
      ['execution_model_call_entity', 'executionId'],
    ]) {
      if (tableExists(manager, table))
        await manager.query(`DELETE FROM ${table} WHERE ${owner} IN (SELECT id FROM execution_trace_entity WHERE projectId=?)`, [projectId]);
    }
  }
  if ((await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='behavior_prompt_history'")).length)
    await manager.query('DELETE FROM behavior_prompt_history WHERE projectId = ?', [projectId]);
  if ((await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='remote_git_branch_sessions'")).length)
    await manager.query('DELETE FROM remote_git_branch_sessions WHERE project_id = ?', [projectId]);
  const revisionSets = metadata.find((item) => item.tableName === 'project_workspace_revision_set_entity');
  const revisions = metadata.find((item) => item.tableName === 'project_workspace_revision_entity');
  if (revisionSets && revisions) {
    const sets = await manager.getRepository(revisionSets.target).findBy({ projectId });
    for (const set of sets) await manager.getRepository(revisions.target).delete({ revisionSetId: set.id });
  }
  if ((await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='eval_trial_entity'")).length) {
    if ((await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='eval_run_entity'")).length) {
      await manager.query('DELETE FROM eval_trial_entity WHERE runId IN (SELECT id FROM eval_run_entity WHERE projectId = ?)', [projectId]);
    }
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
    'eval_proposal_entity',
    'eval_run_entity',
    'execution_trace_entity',
    'native_plugin_requirement',
  ]) {
    const entity = metadata.find((item) => item.tableName === table);
    if (entity) await manager.getRepository(entity.target).delete({ projectId });
  }
}
