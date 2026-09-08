import type { DataSource } from 'typeorm';
import type { HistorySettingEntity } from '../entities/history-setting.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';

/** Filter before materialization; historical batches from other scopes must
 * neither consume application memory nor suppress this scope's sources. */
export async function pendingCurationSources(
  db: DataSource,
  setting: HistorySettingEntity,
  personal: HistorySettingEntity,
  purpose: 'memory' | 'chronicle',
): Promise<HistorySourceEntity[]> {
  const activation =
    purpose === 'chronicle' ? (setting.chroniclesEnabledAfter ?? setting.enabledAfter) : (personal.historyEnabledAfter ?? personal.enabledAfter);
  const query = db
    .getRepository(HistorySourceEntity)
    .createQueryBuilder('source')
    .where('source.principalId = :principal AND source.state = :available', { principal: setting.principalId, available: 'available' })
    .andWhere('source.observedAt >= :enabledAfter AND source.createdAt >= :activation', { enabledAfter: setting.enabledAfter, activation });
  if (setting.scopeType === 'project') query.andWhere('source.projectId = :projectId', { projectId: setting.scopeId });
  if (purpose === 'memory') query.andWhere('source.kind = :historyKind', { historyKind: 'computer-history' });
  if (!personal.policy.enabled) query.andWhere('source.kind != :disabledKind', { disabledKind: 'computer-history' });
  query.andWhere(
    `NOT EXISTS (
    SELECT 1 FROM curation_batch_entity handled, json_each(handled.sources) reference
    WHERE json_extract(handled.authority, '$.principalId') = :principal
      AND json_extract(handled.authority, '$.target.type') = :scopeType
      AND json_extract(handled.authority, '$.target.id') = :scopeId
      AND handled.purpose = :purpose
      AND json_extract(reference.value, '$.id') = source.id
      AND json_extract(reference.value, '$.hash') = source.hash
  )`,
    { scopeType: setting.scopeType, scopeId: setting.scopeId, purpose },
  );
  return query.orderBy('source.observedAt', 'ASC').addOrderBy('source.id', 'ASC').take(100).getMany();
}
