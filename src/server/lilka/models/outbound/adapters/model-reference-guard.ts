import { type EntityManager, In } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import { routerModelEntries } from '@/server/shared/types/custom-model-router';
import { ModelEntity } from '../../domain/entities/model.entity';

/** Run in the same transaction as deletion so catalog refresh cannot sever local identities. */
export async function referencedModelIds(manager: EntityManager, ids: string[], includeHistory: boolean): Promise<Set<string>> {
  const referenced = new Set<string>();
  if (!ids.length) return referenced;
  const candidates = new Set(ids);
  // Include every owning FK to a model, including preferences and legacy agents.
  for (const metadata of manager.connection.entityMetadatas) {
    for (const relation of metadata.relations.filter((item) => item.isOwning && item.inverseEntityMetadata.target === ModelEntity)) {
      for (const column of relation.joinColumns) {
        const rows = await manager
          .createQueryBuilder(metadata.target, 'owner')
          .select(`owner.${column.propertyPath}`, 'modelId')
          .where(`owner.${column.propertyPath} IN (:...ids)`, { ids })
          .getRawMany<{ modelId: string }>();
        for (const row of rows) referenced.add(row.modelId);
      }
    }
  }
  const customModels = await manager.getRepository(ModelEntity).find({ select: { id: true, executionSequence: true, routerConfig: true } });
  for (const model of customModels) {
    for (const entry of [...(model.executionSequence ?? []), ...routerModelEntries(model.routerConfig)])
      if (entry.type === 'model' && candidates.has(entry.id)) referenced.add(entry.id);
  }
  if (manager.connection.hasMetadata(AgentEntity)) {
    const agents = await manager.getRepository(AgentEntity).find({
      select: { id: true, executionSequence: true, fallbackModelIds: true },
    });
    for (const agent of agents) {
      for (const entry of agent.executionSequence ?? []) if (entry.type === 'model' && candidates.has(entry.id)) referenced.add(entry.id);
      for (const id of agent.fallbackModelIds ?? []) if (candidates.has(id)) referenced.add(id);
    }
  }
  if (manager.connection.hasMetadata(ProjectSyncMappingEntity)) {
    const mappings = await manager.getRepository(ProjectSyncMappingEntity).find({
      where: { entityType: 'model', localId: In(ids) },
      select: { localId: true },
    });
    for (const mapping of mappings) if (mapping.localId) referenced.add(mapping.localId);
  }
  if (manager.connection.hasMetadata(ExecutionModelCallEntity)) {
    const calls = await manager.getRepository(ExecutionModelCallEntity).find({
      where: {
        modelId: In(ids),
        ...(includeHistory ? {} : { status: In(['prepared', 'sent', 'streaming']) }),
      },
      select: { modelId: true },
    });
    for (const call of calls) if (call.modelId) referenced.add(call.modelId);
  }
  return referenced;
}
