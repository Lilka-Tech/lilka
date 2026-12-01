import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HistoryCaptureCoverageEntity } from '@/server/lilka/memories/domain/entities/history-capture-coverage.entity';
import { HistoryCaptureSegmentEntity } from '@/server/lilka/memories/domain/entities/history-capture-segment.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';

it('authorizes folder rules and revokes attribution when the project folder moves during publication', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'history-folder-ingest-'));
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySourceEntity, HistorySettingEntity, HistoryCaptureSegmentEntity, HistoryCaptureCoverageEntity],
    synchronize: true,
  }).initialize();
  try {
    const base = await realpath(temporary),
      folder = join(base, 'project'),
      other = join(base, 'other');
    await mkdir(folder);
    await mkdir(other);
    const canonicalPath = join(folder, 'document.txt');
    await writeFile(canonicalPath, 'synthetic');
    const principalId = randomUUID(),
      projectId = randomUUID(),
      artifacts = new Map<string, unknown>();
    let currentFolder = folder,
      moveDuringWrite = false;
    const service = new HistoryService(
      db,
      { execute: async () => ({ activeAccountId: principalId }) } as any,
      {
        write: async (_owner: string, path: string, data: unknown) => {
          artifacts.set(path, data);
          if (moveDuringWrite) currentFolder = other;
        },
        remove: async (_owner: string, path: string) => {
          artifacts.delete(path);
        },
      } as any,
    );
    service.assertProject = async (id: string, owner: string) => {
      if (id !== projectId || owner !== principalId) throw new Error('Denied');
      return { id, localFolderPath: currentFolder } as any;
    };
    const rule = { projectId, authorized: true, kind: 'folder' as const, value: folder };
    await expect(service.configure({ rules: [{ ...rule, value: other }] })).rejects.toThrow('current project folder');
    const setting = await service.configure({ policy: HistoryPolicySchema.parse({ enabled: true }), rules: [rule] });
    const event = {
      deviceId: setting.deviceId,
      policyVersion: setting.version,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-08',
      appId: 'synthetic',
      title: 'Fixture',
      text: 'Synthetic',
      accessibilityAvailable: true,
      canonicalPath,
    };
    moveDuringWrite = true;
    await expect(service.ingestSegment({ events: [event] }, principalId)).rejects.toThrow('attribution changed');
    expect(artifacts.size).toBe(0);
    expect(await db.getRepository(HistorySourceEntity).count()).toBe(0);
    moveDuringWrite = false;
    currentFolder = folder;
    const published = await service.ingestSegment({ events: [event] }, principalId);
    expect((await db.getRepository(HistorySourceEntity).findOneByOrFail({ id: published.sourceIds[0] })).projectId).toBe(projectId);
    currentFolder = other;
    const personal = await service.ingestSegment({ events: [{ ...event, sequence: 1 }] }, principalId);
    expect((await db.getRepository(HistorySourceEntity).findOneByOrFail({ id: personal.sourceIds[0] })).projectId).toBeNull();
  } finally {
    await db.destroy();
    await rm(temporary, { recursive: true, force: true });
  }
});

it('publishes whole segments atomically and cleans uncommitted artifacts after file or database failure', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySourceEntity, HistorySettingEntity, HistoryCaptureSegmentEntity, HistoryCaptureCoverageEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID();
    const files = new Map<string, unknown>();
    let writes = 0;
    let failAt = 2;
    const service = new HistoryService(
      db,
      { execute: async () => ({ activeAccountId: principalId }) } as any,
      {
        write: async (_owner: string, path: string, body: unknown) => {
          writes++;
          // Even after the first file is written, no part of this segment is visible.
          if (failAt) expect(await db.getRepository(HistorySourceEntity).count()).toBe(0);
          if (writes === failAt) throw new Error('Fixture disk failure');
          files.set(path, body);
        },
        remove: async (_owner: string, path: string) => {
          files.delete(path);
        },
      } as any,
    );
    const setting = await service.configure({
      policy: HistoryPolicySchema.parse({ enabled: true, excludedDomains: ['excluded.example'], excludedApps: ['private.app'] }),
    });
    const sessionId = randomUUID();
    const events = [0, 1].map((sequence) => ({
      deviceId: setting.deviceId,
      policyVersion: setting.version,
      sessionId,
      sequence,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-07',
      appId: 'fixture',
      title: 'Synthetic window',
      url: 'https://allowed.example',
      text: `Evidence ${sequence}`,
      accessibilityAvailable: true,
      ...(sequence === 0 ? { accessibilityTextLimitReached: true } : {}),
    }));
    for (const url of [undefined, 'https://excluded.example', 'file:///private/file']) {
      await expect(service.ingestSegment({ events: [events[0], { ...events[1], url }] }, principalId)).rejects.toThrow('excluded');
      expect(writes).toBe(0);
      expect(files.size).toBe(0);
      expect(await db.getRepository(HistorySourceEntity).count()).toBe(0);
    }
    for (const appId of [undefined, '', '   ', 'private.app']) {
      // Missing/empty IDs may be rejected by the transport schema even earlier.
      await expect(service.ingestSegment({ events: [events[0], { ...events[1], appId }] }, principalId)).rejects.toThrow();
      expect(writes).toBe(0);
      expect(files.size).toBe(0);
      expect(await db.getRepository(HistorySourceEntity).count()).toBe(0);
    }
    for (const canonicalPath of ['relative/document.txt', '/missing/history-capture-document.txt', '/']) {
      await expect(service.ingestSegment({ events: [events[0], { ...events[1], canonicalPath }] }, principalId)).rejects.toThrow('document path');
      expect(writes).toBe(0);
      expect(await db.getRepository(HistorySourceEntity).count()).toBe(0);
      await expect(service.ingest({ ...events[0]!, canonicalPath }, principalId)).rejects.toThrow('document path');
      expect(writes).toBe(0);
    }
    await expect(service.ingestSegment({ events }, principalId)).rejects.toThrow('disk failure');
    expect(files.size).toBe(0);
    expect(await db.getRepository(HistorySourceEntity).count()).toBe(0);
    expect(await db.query('SELECT id FROM history_capture_segment')).toEqual([]);
    failAt = 0;
    const result = await service.ingestSegment({ events }, principalId);
    expect(result.sourceIds).toHaveLength(2);
    expect(result.duplicate).toBe(false);
    expect(await db.getRepository(HistorySourceEntity).count()).toBe(2);
    expect(files.size).toBe(2);
    const stored = [...files.values()] as Array<Record<string, unknown>>;
    expect(stored.find((event) => event.sequence === 0)?.accessibilityTextLimitReached).toBe(true);
    expect(stored.find((event) => event.sequence === 1)).not.toHaveProperty('accessibilityTextLimitReached');
    await expect(service.ingestSegment({ events: [{ ...events[0], accessibilityTextLimitReached: false }] }, principalId)).rejects.toThrow(
      'different evidence',
    );
    const repeated = await service.ingestSegment({ events }, principalId);
    expect(repeated.sourceIds).toEqual(result.sourceIds);
    expect(repeated.duplicate).toBe(true);
    expect(await db.query('SELECT id FROM history_capture_segment')).toHaveLength(1);
    await expect(service.ingestSegment({ events: [events[0], { ...events[1], sessionId: randomUUID() }] }, principalId)).rejects.toThrow(
      'inconsistent sequence',
    );
    await expect(service.ingestSegment({ events: [{ ...events[0], text: 'Conflicting content' }] }, principalId)).rejects.toThrow('different evidence');
    await db.query("CREATE TRIGGER fail_segment BEFORE INSERT ON history_capture_segment BEGIN SELECT RAISE(ABORT, 'Fixture publication failure'); END");
    const later = events.map((event) => ({ ...event, sessionId: randomUUID() }));
    later[1]!.sessionId = later[0]!.sessionId;
    await expect(service.ingestSegment({ events: later }, principalId)).rejects.toThrow('publication failure');
    expect(await db.getRepository(HistorySourceEntity).count()).toBe(2);
    expect(files.size).toBe(2);
    expect(await db.query('SELECT sessionId FROM history_capture_coverage')).toHaveLength(1);
    await db.query('DROP TRIGGER fail_segment');
    await service.configure({ policy: HistoryPolicySchema.parse({ enabled: false }) });
    await expect(service.ingestSegment({ events: later }, principalId)).rejects.toThrow('authorization changed');
  } finally {
    await db.destroy();
  }
});
