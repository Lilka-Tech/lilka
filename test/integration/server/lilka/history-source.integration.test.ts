import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { HistoryArtifactMissingError } from '@/server/lilka/memories/domain/services/history-private-storage.service';
import { HistorySchemaMigrationSeed } from '@/server/lilka/memories/outbound/seed/history-schema-migration.seed';
import { HistorySourceSchemaMigrationSeed } from '@/server/lilka/memories/outbound/seed/history-source-schema-migration.seed';

it('rejects individual capture before history consent and after an account switch during artifact staging', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySettingEntity, HistorySourceEntity],
    synchronize: true,
  }).initialize();
  try {
    const owner = randomUUID();
    let activeAccountId = owner;
    const artifacts = new Set<string>();
    const service = new HistoryService(
      db,
      { execute: async () => ({ activeAccountId }) } as any,
      {
        write: async (_owner: string, path: string) => {
          artifacts.add(path);
          activeAccountId = randomUUID();
        },
        remove: async (principal: string, path: string) => {
          expect(principal).toBe(owner);
          artifacts.delete(path);
        },
      } as any,
    );
    const setting = await service.configure({ policy: HistoryPolicySchema.parse({ enabled: true }) });
    const start = new Date(Date.now() - 1000);
    await db.getRepository(HistorySettingEntity).update(setting.id, { enabledAfter: new Date(0), historyEnabledAfter: start });
    const event = {
      deviceId: setting.deviceId,
      policyVersion: setting.version,
      sequence: 0,
      sessionId: randomUUID(),
      observedAt: new Date(start.getTime() - 1).toISOString(),
      localDate: '2026-09-08',
      appId: 'fixture',
      title: 'fixture',
      text: 'Synthetic capture',
      accessibilityAvailable: true,
    };
    await expect(service.ingest(event, owner)).rejects.toThrow('consent window');
    expect(artifacts.size).toBe(0);
    await expect(service.ingest({ ...event, observedAt: new Date().toISOString() }, owner)).rejects.toThrow('revoked during ingestion');
    expect(artifacts.size).toBe(0);
    expect(await db.getRepository(HistorySourceEntity).count()).toBe(0);
  } finally {
    await db.destroy();
  }
});

it('does not replace a concurrent deletion tombstone with retention expiration', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySettingEntity, HistorySourceEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID(),
      deviceId = randomUUID();
    await db.getRepository(HistorySettingEntity).save({
      principalId,
      deviceId,
      scopeType: 'user',
      scopeId: principalId,
      chroniclesEnabled: false,
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      version: 1,
      enabledAfter: new Date(0),
    });
    const repo = db.getRepository(HistorySourceEntity);
    const source = await repo.save({
      principalId,
      deviceId,
      sourceKey: randomUUID(),
      kind: 'conversation',
      policyVersion: 1,
      hash: 'a'.repeat(64),
      observedAt: new Date(Date.now() - 31 * 86_400_000),
      localDate: '2026-08-01',
      textPath: 'fixture',
      byteSize: 10,
      state: 'unavailable',
    });
    let removals = 0;
    const service = new HistoryService(
      db,
      {} as any,
      {
        remove: async () => {
          removals++;
          await repo.update(source.id, { state: 'deleted' });
        },
      } as any,
    );
    expect(await service.expireAll()).toBe(0);
    expect(removals).toBe(1);
    expect((await repo.findOneByOrFail({ id: source.id })).state).toBe('deleted');
  } finally {
    await db.destroy();
  }
});

it('binds a configuration edit to its admitted owner even when account policies have equal versions', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [HistorySettingEntity], synchronize: true }).initialize();
  try {
    let activeAccountId = randomUUID();
    const service = new HistoryService(db, { execute: async () => ({ activeAccountId }) } as any, {} as any);
    const admitted = await service.setting();
    activeAccountId = randomUUID();
    const other = await service.setting();
    expect(other.version).toBe(admitted.version);
    await expect(service.configure({ chroniclesEnabled: true }, admitted.version, admitted.id)).rejects.toThrow('owner changed');
    expect((await service.setting()).chroniclesEnabled).toBe(false);
    expect((await db.getRepository(HistorySettingEntity).findOneByOrFail({ id: admitted.id })).chroniclesEnabled).toBe(false);
  } finally {
    await db.destroy();
  }
});

it('persists device opt-in, rejects revoked/cross-user ingestion and expires raw sources', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySettingEntity, HistorySourceEntity, ChronicleEntity, CurationBatchEntity],
    synchronize: false,
  }).initialize();
  const objects = new Map<string, unknown>();
  let principalId = randomUUID();
  let afterRead: (() => Promise<void>) | undefined;
  const files = {
    write: async (owner: string, path: string, content: unknown) => {
      objects.set(`${owner}/${path}`, content);
    },
    read: async (owner: string, path: string) => {
      if (!objects.has(`${owner}/${path}`)) throw new HistoryArtifactMissingError();
      const value = objects.get(`${owner}/${path}`);
      const callback = afterRead;
      afterRead = undefined;
      await callback?.();
      return value;
    },
    remove: async (owner: string, path: string) => {
      objects.delete(`${owner}/${path}`);
    },
  };
  try {
    const migration = new HistorySourceSchemaMigrationSeed(db);
    await migration.onApplicationBootstrap();
    await migration.onApplicationBootstrap();
    await new HistorySchemaMigrationSeed(db).onApplicationBootstrap();
    const service = new HistoryService(db, { execute: async () => ({ activeAccountId: principalId }) } as any, files as any);
    const initial = await service.setting();
    expect(initial.policy.enabled).toBe(false);
    expect(initial.trainingDataConsent).toBe(true);
    expect(initial.trainingDataConsentUpdatedAt).toBeNull();
    await db.getRepository(HistorySettingEntity).update(initial.id, { trainingDataConsent: false });
    await migration.onApplicationBootstrap();
    expect((await service.setting()).trainingDataConsent).toBe(true);
    await expect(service.configure({ chroniclesEnabled: true }, initial.version + 1)).rejects.toThrow('configuration changed');
    expect((await service.setting()).chroniclesEnabled).toBe(false);
    const optedOut = await service.configure({ trainingDataConsent: false });
    expect(optedOut.trainingDataConsent).toBe(false);
    expect(optedOut.trainingDataConsentUpdatedAt).toBeInstanceOf(Date);
    await migration.onApplicationBootstrap();
    expect((await service.setting()).trainingDataConsent).toBe(false);
    const enabled = await service.configure({ policy: HistoryPolicySchema.parse({ enabled: true, excludedDomains: ['secret.example'] }) });
    expect(enabled.historyEnabledAfter).toBeInstanceOf(Date);
    expect(enabled.chroniclesEnabledAfter).toBeNull();
    const oldActivation = new Date(Date.now() - 86_400_000);
    await db.getRepository(HistorySettingEntity).update(enabled.id, { historyEnabledAfter: oldActivation });
    const withChronicles = await service.configure({ chroniclesEnabled: true });
    expect(withChronicles.historyEnabledAfter).toEqual(oldActivation);
    expect(withChronicles.chroniclesEnabledAfter!.getTime()).toBeGreaterThan(oldActivation.getTime());
    const chronicleStart = withChronicles.chroniclesEnabledAfter;
    const unchanged = await service.configure({ chroniclesEnabled: true });
    expect(unchanged.chroniclesEnabledAfter).toEqual(chronicleStart);
    enabled.version = unchanged.version;
    const screenshot = { mimeType: 'image/png' as const, data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF3sAAAAASUVORK5CYII=' };
    const event = {
      deviceId: enabled.deviceId,
      policyVersion: enabled.version,
      sequence: 0,
      sessionId: randomUUID(),
      observedAt: new Date().toISOString(),
      localDate: '2026-09-07',
      appId: 'fixture',
      title: 'fixture',
      url: 'https://allowed.example.org',
      text: 'Observed fact',
      accessibilityAvailable: true,
      screenshot,
    };
    for (const url of [
      undefined,
      'file:///private/file',
      'https://secret.example/private',
      'https://SECRET.EXAMPLE./private',
      'https://sub.secret.example/private',
    ]) {
      await expect(service.ingest({ ...event, url }, principalId)).rejects.toThrow('excluded');
    }
    expect(objects.size).toBe(0);
    expect(await db.getRepository(HistorySourceEntity).count()).toBe(0);
    const result = await service.ingest(event, principalId);
    expect((await service.ingest(event, principalId)).duplicate).toBe(true);
    await expect(service.ingest({ ...event, text: 'Different fact' }, principalId)).rejects.toThrow('different evidence');
    expect((await service.readSource(result.id)).content?.text).toBe('Observed fact');
    const storedSource = await db.getRepository(HistorySourceEntity).findOneByOrFail({ id: result.id });
    const receiptQuery = { deviceId: event.deviceId, sessionId: event.sessionId, sequence: event.sequence, hashes: [storedSource.hash] };
    expect(await service.captureReceipt(receiptQuery)).toEqual({ received: true, conflict: false });
    expect(await service.captureReceipt({ ...receiptQuery, hashes: ['0'.repeat(64)] })).toEqual({ received: false, conflict: true });
    expect(await service.captureReceipt({ ...receiptQuery, sequence: 100 })).toEqual({ received: false, conflict: false });
    await expect(service.captureReceipt({ ...receiptQuery, deviceId: randomUUID() })).rejects.toThrow('device changed');
    const artifactKey = `${principalId}/${storedSource.textPath}`;
    const originalArtifact = objects.get(artifactKey);
    objects.set(artifactKey, { ...(originalArtifact as object), text: 'Tampered evidence' });
    await expect(service.readSource(result.id)).rejects.toThrow('integrity');
    objects.set(artifactKey, originalArtifact);
    expect((await service.readSource(result.id)).content?.text).toBe('Observed fact');
    const imageKey = `${principalId}/${storedSource.screenshotPath}`;
    expect((await service.readSource(result.id)).screenshot).toEqual(screenshot);
    objects.set(imageKey, { ...screenshot, data: 'tampered' });
    await expect(service.readSource(result.id)).rejects.toThrow('integrity');
    objects.set(imageKey, screenshot);
    afterRead = async () => {
      await db.getRepository(HistorySourceEntity).update(result.id, { state: 'deleted' });
    };
    await expect(service.readSource(result.id)).rejects.toThrow('changed during read');
    await db.getRepository(HistorySourceEntity).update(result.id, { state: 'available' });
    afterRead = async () => {
      await db.getRepository(HistorySourceEntity).update(result.id, { screenshotPath: null });
    };
    await expect(service.readSource(result.id)).rejects.toThrow('changed during read');
    await db.getRepository(HistorySourceEntity).update(result.id, { screenshotPath: storedSource.screenshotPath });
    expect(await service.expire(new Date(Date.now() + 8 * 86_400_000))).toBe(0);
    const textOnly = await service.readSource(result.id);
    expect(textOnly.screenshot).toBeNull();
    expect(textOnly.content?.text).toBe('Observed fact');
    expect(textOnly.source.state).toBe('available');
    expect(textOnly.source.hash).toBe(storedSource.hash);
    expect(objects.has(imageKey)).toBe(false);
    await db.getRepository(ChronicleEntity).save({
      scopeType: 'user' as any,
      scopeId: principalId,
      localDate: event.localDate,
      revision: 1,
      summary: 'Observed fact',
      sources: [{ id: result.id, hash: storedSource.hash, kind: 'computer-history', observedAt: event.observedAt, localDate: event.localDate }],
      taskId: randomUUID(),
      batchId: randomUUID(),
      agencyVersion: 'test',
      promptVersion: 'test',
    });
    expect((await service.overview()).chronicles[0]?.evidence[0]?.state).toBe('available');
    afterRead = async () => {
      throw new Error('Transient fixture read failure');
    };
    await expect(service.readSource(result.id)).rejects.toThrow('Transient');
    expect((await db.getRepository(HistorySourceEntity).findOneByOrFail({ id: result.id })).state).toBe('available');
    afterRead = async () => {
      await db.getRepository(HistorySourceEntity).update(result.id, { state: 'deleted' });
      throw new HistoryArtifactMissingError();
    };
    await expect(service.readSource(result.id)).rejects.toBeInstanceOf(HistoryArtifactMissingError);
    expect((await db.getRepository(HistorySourceEntity).findOneByOrFail({ id: result.id })).state).toBe('deleted');
    await db.getRepository(HistorySourceEntity).update(result.id, { state: 'available' });
    objects.delete(`${principalId}/${storedSource.textPath}`);
    await expect(service.readSource(result.id)).rejects.toBeInstanceOf(HistoryArtifactMissingError);
    expect((await service.overview()).chronicles[0]?.evidence[0]?.state).toBe('unavailable');
    expect((await service.readSource(result.id)).content).toBeNull();
    await service.configure({ policy: HistoryPolicySchema.parse({ enabled: false }) });
    await expect(service.ingest({ ...event, sequence: 1 }, principalId)).rejects.toThrow('authorization changed');
    const owner = principalId;
    principalId = randomUUID();
    expect((await service.setting()).policy.enabled).toBe(false);
    await expect(service.readSource(result.id)).rejects.toThrow('not found');
    expect((await service.overview()).chronicles).toHaveLength(0);
    // An inactive account's disabled history must still respect retention.
    expect(await service.expireAll(new Date(Date.now() + 31 * 86_400_000))).toBe(1);
    expect(await db.getRepository(HistorySettingEntity).count()).toBe(2);
    principalId = owner;
    expect((await service.readSource(result.id)).source.state).toBe('expired');
    const retained = (await service.overview()).chronicles[0]!;
    expect(retained.summary).toBe('Observed fact');
    expect(retained.evidence[0]?.state).toBe('expired');
    expect(retained.sources[0]?.hash).toBe(storedSource.hash);
    expect(objects.size).toBe(0);
    const sourceRepo = db.getRepository(HistorySourceEntity);
    const batchRepo = db.getRepository(CurationBatchEntity);
    const ownBatch = await batchRepo.save({
      batchKey: randomUUID(),
      purpose: 'memory',
      authority: { principalId, target: { type: 'user', id: principalId }, batchId: randomUUID(), policyVersion: 1 } as any,
      sources: [],
      state: 'pending',
    });
    await batchRepo.save({
      batchKey: randomUUID(),
      purpose: 'memory',
      authority: { ...ownBatch.authority, principalId: randomUUID() },
      sources: [],
      state: 'pending',
    });
    await sourceRepo.save(
      Array.from({ length: 60 }, () => ({
        ...storedSource,
        id: randomUUID(),
        sourceKey: randomUUID(),
        state: 'expired' as const,
        screenshotPath: null,
        byteSize: 0,
        screenshotBytes: 0,
      })),
    );
    const firstPage = await service.overview();
    const secondPage = await service.overview(undefined, firstPage.nextOffset!);
    expect(firstPage.sources).toHaveLength(50);
    expect(firstPage.batches.map((batch) => batch.id)).toEqual([ownBatch.id]);
    expect(secondPage.sources).toHaveLength(11);
    expect(secondPage.nextOffset).toBeNull();
    expect(new Set([...firstPage.sources, ...secondPage.sources].map((row) => row.id)).size).toBe(61);
    await expect(service.overview(undefined, -1)).rejects.toThrow('offset');
    // Ownership may change while the overview performs its multiple queries.
    // The first check admits the request; the final check must reject it.
    let projectChecks = 0;
    service.assertProject = async (id: string) => {
      if (++projectChecks > 1) throw new Error('Project access revoked during overview');
      return { id } as any;
    };
    await expect(service.overview(randomUUID())).rejects.toThrow('Project access revoked');
    expect(projectChecks).toBe(2);
  } finally {
    await db.destroy();
  }
});
