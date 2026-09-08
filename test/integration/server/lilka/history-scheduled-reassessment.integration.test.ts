import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { scheduledReassessment } from '@/server/lilka/memories/domain/services/scheduled-reassessment';

it('reaches an authorized batch beyond obsolete grants without replaying them or mutating queue state', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [CurationBatchEntity, HistorySettingEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID();
    const setting = await db.getRepository(HistorySettingEntity).save({
      principalId,
      scopeType: 'user',
      scopeId: principalId,
      deviceId: randomUUID(),
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      version: 2,
      enabledAfter: new Date(),
    });
    const repo = db.getRepository(CurationBatchEntity);
    const make = (index: number, current: boolean) => {
      const id = randomUUID(),
        batchKey = `scheduled-fixture-${index}`;
      return repo.create({
        id,
        batchKey,
        purpose: 'memory',
        state: 'pending',
        createdAt: new Date(index * 1000),
        sources: [],
        authority: {
          principalId,
          batchId: id,
          policyVersion: 2,
          capturePolicyVersion: 2,
          target: { type: MemoryStoreScopeType.USER, id: principalId },
          reassessment: { deletionId: randomUUID(), writeId: randomUUID() },
        },
        reassessmentResumeConsent: {
          version: 1,
          principalId,
          batchId: id,
          batchKey,
          policyVersion: current ? 2 : 1,
          capturePolicyVersion: 2,
          authorizedAt: new Date().toISOString(),
        },
      });
    };
    const old = Array.from({ length: 150 }, (_, i) => make(i, false));
    const eligible = make(151, true);
    await repo.save([...old, eligible]);
    expect((await scheduledReassessment(db, setting, setting))?.id).toBe(eligible.id);
    expect(await repo.countBy({ state: 'pending' })).toBe(151);
    expect((await repo.findOneByOrFail({ id: old[0]!.id })).reassessmentResumeConsent?.policyVersion).toBe(1);
    // A second stale prefix has valid grants but depends on disabled capture.
    for (const batch of old) {
      batch.reassessmentResumeConsent!.policyVersion = 2;
      batch.sources = [{ id: randomUUID(), kind: 'computer-history', hash: 'a'.repeat(64), observedAt: new Date().toISOString(), localDate: '2026-09-08' }];
      batch.authority.deviceId = randomUUID();
    }
    await repo.save(old);
    expect((await scheduledReassessment(db, setting, setting))?.id).toBe(eligible.id);
    setting.policy.enabled = true;
    expect((await scheduledReassessment(db, setting, setting))?.id).toBe(eligible.id);
    await repo.update(eligible.id, { state: 'unknown' });
    expect(await scheduledReassessment(db, setting, setting)).toBeNull();
  } finally {
    await db.destroy();
  }
});
