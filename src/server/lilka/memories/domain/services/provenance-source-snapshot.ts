import type { EntityManager } from 'typeorm';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { CurationBatchEntity } from '../entities/curation-batch.entity';
import { HistorySettingEntity } from '../entities/history-setting.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';
import { type CurationAuthority, sameCurationAuthority } from '../history.types';
import { resolvePrivateMemoryPrincipal } from './private-memory-principal';

/** Run inside the transaction publishing a provenance contribution. */
export async function assertProvenanceSourceSnapshot(manager: EntityManager, authority: CurationAuthority, sourceIds: string[]) {
  const user = await manager.getRepository(UserSettingsEntity).findOne({ where: {}, select: { id: true, activeAccountId: true } });
  if (!user || resolvePrivateMemoryPrincipal(user) !== authority.principalId) throw new Error('Account changed before provenance publication');
  const batch = await manager.getRepository(CurationBatchEntity).findOneBy({ id: authority.batchId });
  if (
    !batch ||
    batch.state !== 'running' ||
    !authority.leaseToken ||
    batch.leaseToken !== authority.leaseToken ||
    !batch.leaseUntil ||
    batch.leaseUntil <= new Date() ||
    !sameCurationAuthority(batch.authority, authority)
  ) {
    throw new Error('Curation changed before provenance publication');
  }
  if (!sourceIds.length) throw new Error('Provenance requires supporting evidence');
  const settings = manager.getRepository(HistorySettingEntity);
  const setting = await settings.findOneBy({ principalId: authority.principalId, scopeType: authority.target.type, scopeId: authority.target.id });
  if (!setting || setting.version !== authority.policyVersion || (batch.purpose === 'chronicle' && !setting.chroniclesEnabled)) {
    throw new Error('Policy changed before provenance publication');
  }
  if (batch.sources.some((source) => source.kind === 'computer-history')) {
    const personal = await settings.findOneBy({ principalId: authority.principalId, scopeType: 'user', scopeId: authority.principalId });
    if (
      !personal ||
      !personal.policy.enabled ||
      personal.version !== authority.capturePolicyVersion ||
      (authority.deviceId && personal.deviceId !== authority.deviceId)
    ) {
      throw new Error('Capture policy changed before provenance publication');
    }
  }
  for (const id of new Set(sourceIds)) {
    const reference = batch.sources.find((source) => source.id === id);
    const source = await manager.getRepository(HistorySourceEntity).findOneBy({ id, principalId: authority.principalId });
    if (
      !reference ||
      !source ||
      source.state !== 'available' ||
      source.hash !== reference.hash ||
      (authority.target.type === 'project' && source.projectId !== authority.target.id)
    ) {
      throw new Error('Evidence changed before provenance publication');
    }
  }
}
