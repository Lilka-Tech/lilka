import type { DeepPartial, QueryDeepPartialEntity, Repository, UpdateResult } from 'typeorm';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import type { ConversationEntity } from '../entities/conversation.entity';

// Only these fields are projected into shared conversation metadata. Activity,
// workspace bindings and session context must not publish a stale public value.
const SHARED_FIELDS = ['title', 'kind', 'surface', 'targetId', 'parentConversationId', 'archived', 'settled', 'projectId'] as const;

function isSettledOnlyMutation(data: DeepPartial<ConversationEntity>): boolean {
  const definedKeys = Object.entries(data)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
  return definedKeys.length === 1 && definedKeys[0] === 'settled';
}

/** Ordinary edits advance local activity monotonically; imports retain their source revision via SQL. */
export function updateConversationState(repository: Repository<ConversationEntity>, id: string, data: DeepPartial<ConversationEntity>): Promise<UpdateResult> {
  return runSerializedRepositoryWrite(repository, async () => {
    const current = await repository.findOne({ where: { id: id as UUID } });
    if (!current) return repository.update(id, data as QueryDeepPartialEntity<ConversationEntity>);
    const priorActivity = current.updatedAt.getTime();
    const priorMetadata = (current.portableMetadataUpdatedAt ?? current.updatedAt).getTime();
    const requestedTime = data.updatedAt instanceof Date ? data.updatedAt.getTime() : 0;
    const preserveActivityTimestamp = isSettledOnlyMutation(data);
    const updatedAt = preserveActivityTimestamp ? current.updatedAt : new Date(Math.max(Date.now(), priorActivity + 1, requestedTime));
    const sharedEdit = SHARED_FIELDS.some((field) => data[field] !== undefined && data[field] !== current[field]);
    const portableMetadataUpdatedAt = new Date(sharedEdit ? Math.max(Date.now(), updatedAt.getTime(), priorMetadata + 1) : priorMetadata);
    return repository.update(id, {
      ...data,
      ...(data.projectId === undefined && current.projectId ? { projectId: current.projectId } : {}),
      updatedAt,
      portableMetadataUpdatedAt,
      portableMetadataDirty: sharedEdit || current.portableMetadataDirty,
    } as QueryDeepPartialEntity<ConversationEntity>);
  });
}
