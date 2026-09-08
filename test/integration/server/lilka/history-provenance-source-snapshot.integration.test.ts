import { expect, it } from 'bun:test';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { assertProvenanceSourceSnapshot } from '@/server/lilka/memories/domain/services/provenance-source-snapshot';

it('rejects deleted, changed, foreign or unlisted evidence and expired publication leases', async () => {
  const authority = {
    principalId: crypto.randomUUID(),
    batchId: crypto.randomUUID(),
    target: { type: 'project', id: crypto.randomUUID() },
    policyVersion: 1,
    leaseToken: crypto.randomUUID(),
  } as any;
  const batch = {
    authority,
    state: 'running',
    leaseToken: authority.leaseToken,
    leaseUntil: new Date(Date.now() + 60000),
    sources: [{ id: 'source', hash: 'hash' }],
  };
  let source: any = { id: 'source', principalId: authority.principalId, state: 'available', hash: 'hash', projectId: authority.target.id };
  const original = { ...source };
  const policy = { version: 1, chroniclesEnabled: true, policy: { enabled: true } };
  const user = { id: authority.principalId, activeAccountId: null as string | null };
  const manager = {
    getRepository: (entity: unknown) => ({
      findOne: async () => user,
      findOneBy: async (where: any) =>
        entity === CurationBatchEntity
          ? batch
          : entity === HistorySettingEntity
            ? policy
            : source && source.id === where.id && source.principalId === where.principalId
              ? source
              : null,
    }),
  } as any;
  await assertProvenanceSourceSnapshot(manager, authority, ['source']);
  user.activeAccountId = crypto.randomUUID();
  await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Account changed');
  user.activeAccountId = null;
  for (const change of [{ state: 'deleted' }, { state: 'expired' }, { hash: 'changed' }, { principalId: 'other' }, { projectId: 'other' }]) {
    source = { ...original, ...change };
    await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Evidence changed');
  }
  source = null;
  await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Evidence changed');
  source = original;
  policy.version = 2;
  await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Policy changed');
  policy.version = 1;
  (batch.sources[0] as any).kind = 'computer-history';
  authority.capturePolicyVersion = 1;
  policy.policy.enabled = false;
  await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Capture policy changed');
  policy.policy.enabled = true;
  authority.capturePolicyVersion = 2;
  await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Capture policy changed');
  authority.capturePolicyVersion = 1;
  (batch as any).purpose = 'chronicle';
  policy.chroniclesEnabled = false;
  await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Policy changed');
  policy.chroniclesEnabled = true;
  await expect(assertProvenanceSourceSnapshot(manager, authority, ['unlisted'])).rejects.toThrow('Evidence changed');
  await expect(assertProvenanceSourceSnapshot(manager, authority, [])).rejects.toThrow('requires supporting');
  batch.leaseUntil = new Date(0);
  await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Curation changed');
});
