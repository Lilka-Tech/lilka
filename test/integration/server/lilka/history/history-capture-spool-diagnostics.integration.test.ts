import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DataSource } from 'typeorm';
import { HistoryDesktopSpool } from '@/client/lilka/electron/history-desktop-spool';
import { HistoryStatusOutbox } from '@/client/lilka/electron/history-status-outbox';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { harnessNativeCandidates } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryCaptureCoverageEntity } from '@/server/lilka/memories/domain/entities/history-capture-coverage.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { pendingCurationSources } from '@/server/lilka/memories/domain/services/curation-pending-sources';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { HistoryCaptureCredentialService } from '@/server/lilka/memories/domain/services/history-capture-credential.service';
import { HISTORY_CAPTURE_STATUS_TABLE, listHistoryCaptureStatuses } from '@/server/lilka/memories/domain/services/history-capture-status';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HistoryLilkaSourceService } from '@/server/lilka/memories/domain/services/history-lilka-source.service';
import {
  HistoryArtifactMissingError,
  HistoryStorageBusyError,
  HistoryStorageCapacityError,
} from '@/server/lilka/memories/domain/services/history-private-storage.service';
import { listHistoryDeliveryGaps, receiveHistorySequence, recordHistorySequence } from '@/server/lilka/memories/domain/services/history-sequence-coverage';
import { HistoryTriggerService } from '@/server/lilka/memories/domain/services/history-trigger.service';
import { MemoryEngineMigrationService } from '@/server/lilka/memories/domain/services/memory-engine-migration.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { HistoryCaptureController } from '@/server/lilka/memories/inbound/history-capture.controller';
import { HistoryRouter } from '@/server/lilka/memories/inbound/routers/history.router';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRepository } from '@/server/lilka/triggers/domain/repositories/trigger.repository';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { CapturedHistory } from '@/server/shared/schemas/history-capture.schema';
import { CapturedHistorySchema } from '@/server/shared/schemas/history-capture.schema';
import { createHistoryHarness } from '../../../../harnesses/history.harness';
import { createLilkaDbHarness } from '../../../../harnesses/lilka-server.harness';
import { createTempWorkspace } from '../../../../harnesses/temp-workspace';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

describe('history-capture-activation', () => {
  it('activates capture using the actual USER engine extraction agency and model override, rejecting invalid states before saving', async () => {
    const db = await createLilkaSqliteDataSource().initialize();
    try {
      const principal = randomUUID();
      const agencyId = randomUUID();
      const modelId = randomUUID();
      const agentId = randomUUID();
      const entry = randomUUID();
      let active = principal;
      let saved = 0;
      const history = {
        principal: async () => active,
        setting: async () => ({ id: 'setting', version: 1, principalId: principal, policy: { enabled: false }, chroniclesEnabled: false, rules: [] }),
        configure: async () => {
          saved++;
        },
      };
      const engines = new MemoryEngineStoreService(db);
      const migration = new MemoryEngineMigrationService(db, engines);
      const input = { backend: 'operational', scope: { type: 'user', id: principal } } as any;
      const effective = await engines.read(input);
      const provider = await db.getRepository(ProviderEntity).save({ name: 'fixture', baseUrl: 'http://127.0.0.1' });
      await db
        .getRepository(ModelEntity)
        .save({ id: modelId, provider, name: 'Vision fixture', supportsTools: true, inputModalities: ['image', 'text'] } as any);
      // Agent has no default model: positive result must consume extraction.modelRef.
      await db.getRepository(AgentEntity).save({ id: agentId, name: 'Curator fixture' } as any);
      await db.getRepository(AgencyEntity).save({ id: agencyId, name: 'Explicit capture agency', description: 'fixture', entryStepId: entry } as any);
      await db.getRepository(StepEntity).save([
        { id: entry, agencyId, agentId, name: 'Extract', curationStage: 'operational', stepKind: 'normal' },
        { id: randomUUID(), agencyId, name: 'Done', stepKind: 'final' },
        { id: randomUUID(), agencyId, name: 'Failed', stepKind: 'fail' },
      ] as any);
      const document = structuredClone(effective.revision.document);
      const extraction = document.stages.find((stage) => stage.kind === 'extraction')!;
      extraction.options.agencyId = agencyId;
      extraction.modelRef = modelId;
      const revision = { ...effective.revision, document };
      await db.query('UPDATE memory_engine_revisions SET payload=? WHERE id=?', [JSON.stringify(revision), revision.id]);
      const service = new HistoryCurationService(
        db,
        history as any,
        {} as any,
        { get: (token: any) => (token === MemoryEngineStoreService ? engines : migration) } as any,
        {} as any,
      );
      const router = new HistoryRouter(history as any, service, { sync: async () => {} } as any, {} as any);
      router.overview = async () => ({}) as any;
      const activate = () => router.configure({ policy: { enabled: true }, processingDisclosureAccepted: true } as any);
      await activate();
      expect(saved).toBe(1);
      expect((await service.validateCaptureActivation(principal))[0]?.modelId).toBe(modelId);
      await db.getRepository(ModelEntity).update(modelId, { inputModalities: ['text'] });
      await expect(activate()).rejects.toThrow('image-capable');
      expect(saved).toBe(1);
      await db.getRepository(ModelEntity).update(modelId, { inputModalities: ['image'] });
      const binding = { ...effective.binding, configuration: { ...effective.binding.configuration, enabled: false } };
      await db.query('UPDATE memory_engine_bindings SET payload=? WHERE scope=?', [JSON.stringify(binding), `user:${principal}`]);
      await expect(activate()).rejects.toThrow('disabled');
      expect(saved).toBe(1);
      await db.query('UPDATE memory_engine_bindings SET payload=? WHERE scope=?', [JSON.stringify(effective.binding), `user:${principal}`]);
      const preview = migration.preview.bind(migration);
      migration.preview = async () => ({ pending: true }) as any;
      await expect(activate()).rejects.toThrow('migration requires resolution');
      expect(saved).toBe(1);
      migration.preview = preview;
      const withoutAgency = structuredClone(revision);
      delete withoutAgency.document.stages.find((stage) => stage.kind === 'extraction')!.options.agencyId;
      await db.query('UPDATE memory_engine_revisions SET payload=? WHERE id=?', [JSON.stringify(withoutAgency), revision.id]);
      await expect(activate()).rejects.toThrow('line is not configured');
      expect(saved).toBe(1);
      await db.query('UPDATE memory_engine_revisions SET payload=? WHERE id=?', [JSON.stringify(revision), revision.id]);
      await db.getRepository(ModelEntity).update(modelId, { supportsTools: false });
      await expect(activate()).rejects.toThrow('tool-capable');
      expect(saved).toBe(1);
      await db.getRepository(ModelEntity).update(modelId, { supportsTools: true });
      const original = service.validateAgency.bind(service);
      service.validateAgency = async (...args) => {
        const result = await original(...args);
        active = randomUUID();
        return result;
      };
      await expect(activate()).rejects.toThrow('account changed');
      expect(saved).toBe(1);
    } finally {
      await db.destroy();
    }
  });
});

describe('history-capture-capacity-http', () => {
  it('serializes authenticated quota refusal over Nest/Fastify HTTP without acknowledging private evidence', async () => {
    const token = 'a'.repeat(64);
    const principalId = crypto.randomUUID();
    let calls = 0;
    let refusal: Error = new HistoryStorageCapacityError();
    const publish = async () => {
      calls++;
      throw refusal;
    };
    @Module({
      controllers: [HistoryCaptureController],
      providers: [
        { provide: HistoryService, useValue: { principal: async () => principalId, ingest: publish, ingestSegment: publish } },
        { provide: HistoryCaptureCredentialService, useValue: { token } },
      ],
    })
    class FixtureModule {}
    const app = await NestFactory.create<NestFastifyApplication>(FixtureModule, new FastifyAdapter(), { logger: false });
    try {
      await app.listen(0, '127.0.0.1');
      const base = await app.getUrl();
      const event = {
        deviceId: crypto.randomUUID(),
        sessionId: crypto.randomUUID(),
        policyVersion: 1,
        sequence: 0,
        observedAt: new Date().toISOString(),
        localDate: '2026-09-08',
        appId: 'fixture',
        title: 'Private title',
        text: 'Private evidence',
        accessibilityAvailable: true,
      };
      for (const route of ['events', 'segments']) {
        const body = JSON.stringify(route === 'events' ? event : { events: [event] });
        const request = (extra: Record<string, string> = {}) =>
          fetch(`${base}/history-capture/${route}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-lilka-history-token': token, ...extra },
            body,
          });
        for (const [error, statusCode, code, message] of [
          [new HistoryStorageCapacityError(), 507, 'HISTORY_STORAGE_CAPACITY', 'History storage capacity exceeded; pending capture was not acknowledged'],
          [new HistoryStorageBusyError(), 503, 'HISTORY_STORAGE_BUSY', 'History storage is busy; pending capture was not acknowledged'],
        ] as const) {
          refusal = error;
          const response = await request();
          expect(response.status).toBe(statusCode);
          expect(await response.json()).toEqual({ statusCode, code, message });
        }
        const before = calls;
        for (const extra of [{ origin: 'null' }, { 'sec-fetch-site': 'same-origin' }, { 'x-lilka-history-token': 'invalid' }]) {
          const denied = await request(extra);
          expect(denied.status).toBe(401);
          await denied.arrayBuffer();
        }
        expect(calls).toBe(before);
      }
      expect(calls).toBe(4);
    } finally {
      await app.close();
    }
  });
});

describe('history-capture-status', () => {
  it('authenticates content-free capture diagnostics and deduplicates without changing source sequences', async () => {
    const dbHarness = await createLilkaDbHarness({ entities: [HistorySettingEntity] });
    const db = dbHarness.dataSource;
    try {
      await db.query(HISTORY_CAPTURE_STATUS_TABLE);
      const principal = randomUUID();
      const other = randomUUID();
      const deviceId = randomUUID();
      let active = principal;
      const setting = await db.getRepository(HistorySettingEntity).save({
        principalId: principal,
        scopeId: principal,
        scopeType: 'user',
        deviceId,
        version: 1,
        policy: HistoryPolicySchema.parse({ enabled: true }),
        rules: [],
        enabledAfter: new Date(),
      });
      const history = new HistoryService(db, {} as any, {} as any);
      history.principal = async () => active;
      const controller = new HistoryCaptureController(history, { token: 'a'.repeat(64) } as any);
      const event = { id: randomUUID(), deviceId, sessionId: randomUUID(), policyVersion: 1, observedAt: new Date().toISOString(), state: 'unavailable' };
      await expect(controller.status('wrong', event)).rejects.toThrow();
      await expect(controller.status('a'.repeat(64), event, 'https://example.com')).rejects.toThrow();
      await expect(controller.status('a'.repeat(64), { ...event, title: 'Private window' })).rejects.toThrow();
      expect(await controller.status('a'.repeat(64), event)).toEqual({ id: event.id });
      expect(await controller.status('a'.repeat(64), event)).toEqual({ id: event.id });
      await expect(history.captureStatus({ ...event, state: 'capturing' })).rejects.toThrow('identity conflict');
      await expect(history.captureStatus({ ...event, id: randomUUID(), deviceId: randomUUID() })).rejects.toThrow('authorization');
      await expect(history.captureStatus({ ...event, id: randomUUID(), policyVersion: 2 })).rejects.toThrow('authorization');
      active = other;
      await expect(history.captureStatus(event)).rejects.toThrow('authorization');
      active = principal;
      await db.getRepository(HistorySettingEntity).update(setting.id, { policy: HistoryPolicySchema.parse({ enabled: false }) });
      await expect(history.captureStatus(event)).rejects.toThrow('authorization');
      const rows = await db.query('SELECT * FROM history_capture_status');
      expect(rows).toHaveLength(1);
      expect(rows[0].principalId).toBe(principal);
      expect(rows[0].state).toBe('unavailable');
      expect(await db.query("SELECT name FROM sqlite_master WHERE name='history_source_entity' OR name='history_capture_coverage'")).toEqual([]);
    } finally {
      await dbHarness.close();
    }
  });

  it('expires diagnostics on disabled profiles using receipt time and preserves other owners', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: true });
    try {
      const db = harness.dataSource;
      const principal = harness.getPrincipal();
      const other = randomUUID();
      const deviceId = randomUUID();
      await harness.seedSetting({
        principalId: principal,
        scopeId: principal,
        scopeType: 'user',
        deviceId,
        version: 1,
        policy: HistoryPolicySchema.parse({ enabled: false, textDays: 30 }),
        rules: [],
        enabledAfter: new Date(),
      });
      for (const [owner, received] of [
        [principal, '2026-08-01 00:00:00'],
        [principal, '2026-09-07 00:00:00'],
        [other, '2026-08-01 00:00:00'],
      ]) {
        await db.query('INSERT INTO history_capture_status VALUES(?,?,?,?,?,?,?,?)', [
          owner,
          randomUUID(),
          deviceId,
          randomUUID(),
          1,
          '2099-01-01T00:00:00.000Z',
          'unavailable',
          received,
        ]);
      }
      const service = new HistoryService(db, {} as any, {} as any);
      service.principal = async () => principal;
      expect(await service.expire(new Date('2026-09-08T00:00:00Z'))).toBe(0);
      const rows = await db.query('SELECT principalId,receivedAt FROM history_capture_status ORDER BY receivedAt');
      expect(rows).toHaveLength(2);
      expect(rows[0].principalId).toBe(other);
      expect(rows[1].principalId).toBe(principal);
      expect(rows[1].receivedAt).toBe('2026-09-07 00:00:00');
      expect(await listHistoryCaptureStatuses(db.manager, randomUUID())).toEqual([]);
      expect(await listHistoryCaptureStatuses(db.manager, principal)).toHaveLength(1);
      for (let i = 0; i < 22; i++)
        await db.query('INSERT INTO history_capture_status VALUES(?,?,?,?,?,?,?,?)', [
          principal,
          randomUUID(),
          deviceId,
          randomUUID(),
          1,
          '2026-09-08T00:00:00.000Z',
          'paused',
          '2026-09-08 00:00:00',
        ]);
      const recent = await listHistoryCaptureStatuses(db.manager, principal);
      expect(recent).toHaveLength(20);
      expect(recent.every((row) => row.state === 'paused')).toBe(true);
      expect(recent.map((row) => row.id)).toEqual(
        recent
          .map((row) => row.id)
          .sort()
          .reverse(),
      );
      expect(recent.every((row) => !('principalId' in row))).toBe(true);
    } finally {
      await harness.close();
    }
  });
});

describe('history-collection-cursor', () => {
  it('persists a tied-timestamp cursor and reaches records beyond the first thousand', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const date = new Date();
      const setting = await harness.seedSetting({
        principalId,
        deviceId: randomUUID(),
        scopeType: 'user',
        scopeId: principalId,
        chroniclesEnabled: true,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 1,
        enabledAfter: date,
      });
      const records = Array.from({ length: 1001 }, (_, index) => ({
        id: String(index).padStart(6, '0'),
        createdAt: date,
        role: 'user',
        content: `Fact ${index}`,
      }));
      const query = (rows: typeof records) => {
        let cursorId = '';
        let limit = 0;
        const builder = {
          leftJoinAndSelect: () => builder,
          where: () => builder,
          orderBy: () => builder,
          addOrderBy: () => builder,
          andWhere: (sql: string, params: any) => {
            if (sql.includes('cursorDate')) {
              expect(params.cursorDate).toEqual(date);
              cursorId = params.cursorId;
            }
            return builder;
          },
          take: (value: number) => {
            limit = value;
            return builder;
          },
          getMany: async () => rows.filter((row) => row.id > cursorId).slice(0, limit),
        };
        return builder;
      };
      const facade = {
        getRepository: (entity: any) =>
          entity === MessageEntity
            ? { createQueryBuilder: () => query(records) }
            : entity === TaskEntity
              ? { createQueryBuilder: () => query([]) }
              : db.getRepository(entity),
      };
      const history = { setting: async () => db.getRepository(HistorySettingEntity).findOneByOrFail({ id: setting.id }) };
      const files = { write: async () => {}, remove: async () => {} };
      const first = new HistoryLilkaSourceService(facade as any, history as any, files as any);
      expect(await first.collect()).toBe(1000);
      const resumed = new HistoryLilkaSourceService(facade as any, history as any, files as any);
      expect(await resumed.collect()).toBe(1);
      expect(await resumed.collect()).toBe(0);
      expect(await db.getRepository(HistorySourceEntity).count()).toBe(1001);
      expect((await history.setting()).collectionCursor?.message?.id).toBe('001000');
    } finally {
      await harness.close();
    }
  });
});

describe('history-pending-sources', () => {
  it('selects bounded unhandled sources in SQL without cross-scope suppression', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const deviceId = randomUUID();
      const setting = {
        principalId,
        scopeType: 'user',
        scopeId: principalId,
        enabledAfter: new Date(0),
        policy: HistoryPolicySchema.parse({ enabled: true }),
      } as HistorySettingEntity;
      const rows = await db.getRepository(HistorySourceEntity).save(
        Array.from({ length: 140 }, (_, index) => ({
          principalId,
          deviceId,
          sourceKey: randomUUID(),
          kind: 'computer-history' as const,
          policyVersion: 1,
          hash: 'a'.repeat(64),
          observedAt: new Date(1000 + index),
          localDate: '2026-09-07',
          textPath: 'fixture',
          byteSize: 0,
          state: 'available' as const,
        })),
      );
      const reference = (row: HistorySourceEntity) => ({
        id: row.id,
        hash: row.hash,
        kind: row.kind,
        observedAt: row.observedAt.toISOString(),
        localDate: row.localDate,
      });
      const batches = db.getRepository(CurationBatchEntity);
      await batches.save({
        batchKey: randomUUID(),
        purpose: 'memory',
        state: 'failed',
        authority: { principalId, target: { type: 'user', id: principalId }, batchId: randomUUID(), policyVersion: 1 },
        sources: rows.slice(0, 20).map(reference),
      });
      await batches.save({
        batchKey: randomUUID(),
        purpose: 'memory',
        state: 'completed',
        authority: { principalId: randomUUID(), target: { type: 'user', id: principalId }, batchId: randomUUID(), policyVersion: 1 },
        sources: rows.slice(20).map(reference),
      });
      expect((await pendingCurationSources(db, setting, setting, 'memory')).map((row) => row.id)).toEqual(rows.slice(20, 120).map((row) => row.id));
      expect((await pendingCurationSources(db, setting, setting, 'chronicle')).map((row) => row.id)).toEqual(rows.slice(0, 100).map((row) => row.id));
      await db.getRepository(HistorySourceEntity).update(rows[20]!.id, { state: 'unavailable' });
      const memoryAfterLoss = await pendingCurationSources(db, setting, setting, 'memory');
      expect(memoryAfterLoss.map((row) => row.id)).toEqual(rows.slice(21, 121).map((row) => row.id));
      const chroniclesAfterLoss = await pendingCurationSources(db, setting, setting, 'chronicle');
      expect(chroniclesAfterLoss).toHaveLength(100);
      expect(chroniclesAfterLoss.some((row) => row.id === rows[20]!.id)).toBe(false);
      setting.policy.enabled = false;
      expect(await pendingCurationSources(db, setting, setting, 'chronicle')).toEqual([]);
      setting.policy.enabled = true;
      setting.historyEnabledAfter = new Date(Date.now() + 60_000);
      expect(await pendingCurationSources(db, setting, setting, 'memory')).toEqual([]);
      const project = { ...setting, scopeType: 'project', scopeId: randomUUID() } as HistorySettingEntity;
      expect(await pendingCurationSources(db, project, setting, 'chronicle')).toEqual([]);
    } finally {
      await harness.close();
    }
  });
});

describe('history-segment', () => {
  it('authorizes folder rules and revokes attribution when the project folder moves during publication', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const base = harness.workspace.root;
      const folder = join(base, 'project');
      const other = join(base, 'other');
      await mkdir(folder);
      await mkdir(other);
      const canonicalPath = join(folder, 'document.txt');
      await writeFile(canonicalPath, 'synthetic');
      const principalId = harness.getPrincipal();
      const projectId = randomUUID();
      const artifacts = new Map<string, unknown>();
      let currentFolder = folder;
      let moveDuringWrite = false;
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
      await harness.close();
    }
  });

  it('publishes whole segments atomically and cleans uncommitted artifacts after file or database failure', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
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
      await harness.close();
    }
  });
});

describe('history-sequence-coverage', () => {
  it('tracks compact delivery gaps and closes them for late arrivals without crossing users or sessions', async () => {
    let coverage = receiveHistorySequence({ lastSequence: -1, missing: [] }, 4);
    expect(coverage.missing).toEqual([[0, 3]]);
    coverage = receiveHistorySequence(coverage, 2);
    expect(coverage.missing).toEqual([
      [0, 1],
      [3, 3],
    ]);
    expect(receiveHistorySequence(coverage, 2)).toEqual(coverage);
    for (const sequence of [3, 0, 1]) coverage = receiveHistorySequence(coverage, sequence);
    expect(coverage).toEqual({ lastSequence: 4, missing: [] });
    const dbHarness = await createLilkaDbHarness({ entities: [HistoryCaptureCoverageEntity, HistorySourceEntity] });
    const db = dbHarness.dataSource;
    try {
      const principal = randomUUID();
      const device = randomUUID();
      const session = randomUUID();
      const record = (owner: string, seq: number) => runSerializedTransaction(db, (manager) => recordHistorySequence(manager, owner, device, session, seq));
      await record(principal, 0);
      await record(principal, 3);
      const other = randomUUID();
      await record(other, 0);
      expect((await db.query('SELECT missing FROM history_capture_coverage WHERE principalId=?', [principal]))[0].missing).toBe('[[1,2]]');
      expect((await db.query('SELECT missing FROM history_capture_coverage WHERE principalId=?', [other]))[0].missing).toBe('[]');
      expect((await listHistoryDeliveryGaps(db.manager, principal))[0]?.missingCount).toBe(2);
      expect(await listHistoryDeliveryGaps(db.manager, other)).toEqual([]);
      await record(principal, 2);
      await record(principal, 1);
      expect((await db.query('SELECT missing FROM history_capture_coverage WHERE principalId=?', [principal]))[0].missing).toBe('[]');
      expect(await db.query('SELECT sessionId FROM history_capture_coverage')).toHaveLength(2);
      expect(await listHistoryDeliveryGaps(db.manager, principal)).toEqual([]);
    } finally {
      await dbHarness.close();
    }
  });
});

describe('history-source', () => {
  it('rejects individual capture before history consent and after an account switch during artifact staging', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const owner = harness.getPrincipal();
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
      await harness.close();
    }
  });

  it('does not replace a concurrent deletion tombstone with retention expiration', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const deviceId = randomUUID();
      await harness.seedSetting({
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
      const source = await harness.seedSource({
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
      await harness.close();
    }
  });

  it('binds a configuration edit to its admitted owner even when account policies have equal versions', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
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
      await harness.close();
    }
  });

  it('persists device opt-in, rejects revoked/cross-user ingestion and expires raw sources', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    const db = harness.dataSource;
    const objects = new Map<string, unknown>();
    let principalId = harness.getPrincipal();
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
      const service = new HistoryService(db, { execute: async () => ({ activeAccountId: principalId }) } as any, files as any);
      const initial = await service.setting();
      expect(initial.policy.enabled).toBe(false);
      expect(initial.trainingDataConsent).toBe(true);
      expect(initial.trainingDataConsentUpdatedAt).toBeNull();
      await expect(service.configure({ chroniclesEnabled: true }, initial.version + 1)).rejects.toThrow('configuration changed');
      expect((await service.setting()).chroniclesEnabled).toBe(false);
      const optedOut = await service.configure({ trainingDataConsent: false });
      expect(optedOut.trainingDataConsent).toBe(false);
      expect(optedOut.trainingDataConsentUpdatedAt).toBeInstanceOf(Date);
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
      const screenshot = {
        mimeType: 'image/png' as const,
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF3sAAAAASUVORK5CYII=',
      };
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
      await harness.close();
    }
  });
});

describe('history-trigger', () => {
  it('registers one personal trigger, preserves null project ownership and checks current consent on every firing', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false, extraEntities: [TriggerEntity] });
    const db = harness.dataSource;
    let principalId = harness.getPrincipal();
    const notifyUpdated = mock(() => {});
    const runScheduled = mock(async () => {});
    try {
      const setting = await harness.seedSetting({
        id: randomUUID(),
        principalId,
        scopeType: 'user',
        scopeId: principalId,
        deviceId: randomUUID(),
        chroniclesEnabled: true,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 1,
        enabledAfter: new Date(Date.now() - 3600_000),
        lastProcessedAt: null,
        captureState: 'disabled',
        lastCaptureAt: null,
      });
      const history = {
        principal: async () => principalId,
        setting: async () => db.getRepository(HistorySettingEntity).findOneByOrFail({ id: setting.id }),
        assertProject: async () => {},
      };
      const service = new HistoryTriggerService(
        db,
        history as any,
        { get: (token: unknown) => (token === TriggerRuntimeNotifierContract ? { notifyUpdated } : { runScheduled }) } as any,
      );
      await service.sync();
      await service.sync();
      const rows = await db.getRepository(TriggerEntity).find();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.projectId).toBeNull();
      expect(rows[0]?.historySettingId).toBe(setting.id);
      const repo = new TriggerRepository({ info() {}, debug() {} } as any, db.getRepository(TriggerEntity));
      expect((await repo.findAllOwned()).map((row) => row.id)).toContain(setting.id);
      expect((await repo.findRunnableById(setting.id))?.id).toBe(setting.id);
      await service.fire(rows[0]!);
      expect(runScheduled).toHaveBeenCalledWith(undefined);
      principalId = randomUUID();
      await expect(service.fire(rows[0]!)).rejects.toThrow('owner');
      principalId = setting.principalId;
      await db.getRepository(HistorySettingEntity).update(setting.id, { chroniclesEnabled: false });
      await expect(service.fire(rows[0]!)).rejects.toThrow('disabled');
      expect(runScheduled).toHaveBeenCalledTimes(1);
      await service.sync();
      expect((await db.getRepository(TriggerEntity).findOneByOrFail({ id: setting.id })).isActive).toBe(false);
      expect(notifyUpdated).toHaveBeenCalledTimes(4);
    } finally {
      await harness.close();
    }
  });

  it('exposes project history extraction independently of the project Chronicle toggle', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false, extraEntities: [TriggerEntity] });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const projectId = randomUUID();
      const repo = db.getRepository(HistorySettingEntity);
      const defaults = {
        principalId,
        deviceId: randomUUID(),
        chroniclesEnabled: false,
        version: 1,
        enabledAfter: new Date(),
        rules: [],
        captureState: 'disabled',
      };
      const personal = await repo.save({
        ...defaults,
        scopeType: 'user',
        scopeId: principalId,
        policy: HistoryPolicySchema.parse({ enabled: true }),
        rules: [{ projectId, authorized: true, kind: 'app', value: 'com.example.editor' }],
      });
      const project = await repo.save({ ...defaults, scopeType: 'project', scopeId: projectId, policy: HistoryPolicySchema.parse({}) });
      const history = {
        principal: async () => principalId,
        setting: async (id?: string) => repo.findOneByOrFail({ id: id ? project.id : personal.id }),
        assertProject: async () => {},
      };
      const service = new HistoryTriggerService(db, history as any, { get: () => ({ notifyUpdated() {} }) } as any);
      await service.sync();
      const linked = await service.describe(projectId);
      expect(linked.active).toBe(true);
      expect(linked.memoryEnabled).toBe(true);
      expect(linked.chroniclesEnabled).toBe(false);
      expect(linked.canProcess).toBe(true);
      expect(linked.linkedRules[0]?.value).toBe('com.example.editor');
      await repo.update(personal.id, { rules: [] });
      await service.sync();
      const revoked = await service.describe(projectId);
      expect(revoked.active).toBe(false);
      expect(revoked.canProcess).toBe(false);
      await repo.update(project.id, { chroniclesEnabled: true });
      await service.sync();
      const chroniclesOnly = await service.describe(projectId);
      expect(chroniclesOnly.memoryEnabled).toBe(false);
      expect(chroniclesOnly.canProcess).toBe(true);
    } finally {
      await harness.close();
    }
  });

  it('dispatches only consented pending reassessments without enabling capture or Chronicles', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false, extraEntities: [TriggerEntity] });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const settings = db.getRepository(HistorySettingEntity);
      const setting = await harness.seedSetting({
        principalId,
        scopeType: 'user',
        scopeId: principalId,
        deviceId: randomUUID(),
        chroniclesEnabled: false,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 1,
        enabledAfter: new Date(0),
      });
      const history = { principal: async () => principalId, setting: async () => settings.findOneByOrFail({ id: setting.id }) };
      const batches = db.getRepository(CurationBatchEntity);
      const id = randomUUID();
      const source = { id: randomUUID(), kind: 'conversation' as const, hash: 'a'.repeat(64), observedAt: new Date().toISOString(), localDate: '2026-09-08' };
      const batch = await batches.save({
        id,
        batchKey: 'scheduled-synthetic',
        purpose: 'memory',
        state: 'pending',
        sources: [source],
        authority: {
          principalId,
          batchId: id,
          target: { type: MemoryStoreScopeType.USER, id: principalId },
          policyVersion: 1,
          capturePolicyVersion: 1,
          deviceId: setting.deviceId,
          reassessment: { deletionId: randomUUID(), writeId: randomUUID() },
        },
      });
      const curation = new HistoryCurationService(db, history as any, {} as any, {} as any, {} as any);
      const runs: Array<string | undefined> = [];
      curation.run = async (_project, batchId) => {
        runs.push(batchId);
        if (batchId) await batches.update(batchId, { state: 'completed' });
        return { processed: 0 };
      };
      const triggers = new HistoryTriggerService(
        db,
        history as any,
        { get: (token: unknown) => (token === TriggerRuntimeNotifierContract ? { notifyUpdated() {} } : curation) } as any,
      );
      await triggers.sync();
      expect((await triggers.describe()).active).toBe(false);
      await batches.update(id, {
        reassessmentResumeConsent: {
          version: 1,
          principalId,
          batchId: id,
          batchKey: batch.batchKey,
          policyVersion: 1,
          capturePolicyVersion: 1,
          authorizedAt: new Date().toISOString(),
        },
      });
      await triggers.sync();
      expect(await triggers.describe()).toMatchObject({ active: true, reassessmentPending: true, memoryEnabled: false, chroniclesEnabled: false });
      await batches.update(id, { sources: [{ ...source, kind: 'computer-history' }] });
      await triggers.sync();
      expect((await triggers.describe()).reassessmentPending).toBe(false);
      await batches.update(id, { sources: [source], authority: { ...batch.authority, target: { type: MemoryStoreScopeType.USER, id: randomUUID() } } });
      await triggers.sync();
      expect((await triggers.describe()).reassessmentPending).toBe(false);
      await batches.update(id, { authority: batch.authority });
      await batches.update(id, { state: 'unknown' });
      await triggers.sync();
      expect((await triggers.describe()).active).toBe(false);
      await batches.update(id, { state: 'pending' });
      await settings.update(setting.id, { version: 2 });
      await triggers.sync();
      expect((await triggers.describe()).active).toBe(false);
      await settings.update(setting.id, { version: 1 });
      await triggers.sync();
      await triggers.fire(await db.getRepository(TriggerEntity).findOneByOrFail({ id: setting.id }));
      expect(runs).toEqual([undefined, id]);
      expect(await triggers.describe()).toMatchObject({ active: false, reassessmentPending: false });
      const current = await settings.findOneByOrFail({ id: setting.id });
      expect(current.policy.enabled).toBe(false);
      expect(current.chroniclesEnabled).toBe(false);
    } finally {
      await harness.close();
    }
  });
});

describe('history-desktop-spool', () => {
  const host = process as NodeJS.Process & { resourcesPath?: string };
  const previousResources = host.resourcesPath;
  let nativeDirectory: string | undefined;

  beforeAll(async () => {
    if (!process.env.LILKA_CHECKPOINT_NATIVE_BINARY) return;
    nativeDirectory = await mkdtemp(join(tmpdir(), 'lilka-spool-native-'));
    await mkdir(join(nativeDirectory, 'runtime/native'), { recursive: true });
    await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY, join(nativeDirectory, 'runtime/native/harness-fs.node'));
    host.resourcesPath = nativeDirectory;
  });

  afterAll(async () => {
    if (previousResources === undefined) delete host.resourcesPath;
    else host.resourcesPath = previousResources;
    if (nativeDirectory) await rm(nativeDirectory, { recursive: true, force: true });
  });

  it('revalidates native publication for identical retries instead of trusting existing bytes', async () => {
    const workspace = createTempWorkspace('lilka-spool-retry-lock-');
    const directory = workspace.root;
    try {
      const owner = randomUUID();
      const spool = new HistoryDesktopSpool(directory);
      const event = CapturedHistorySchema.parse({
        deviceId: randomUUID(),
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date().toISOString(),
        localDate: '2026-09-08',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Synthetic evidence',
        accessibilityAvailable: true,
      });
      await spool.stage(owner, event);
      const lock = join(directory, 'computer-history', owner, '.history-quota.lock');
      // An invalid lock must be observed even when every artifact already exists.
      await writeFile(lock, 'invalid');
      await expect(new HistoryDesktopSpool(directory).stage(owner, event)).rejects.toThrow('Invalid history lock file');
      await writeFile(lock, '');
      await spool.stage(owner, event, 0); // Identical publication needs no new capacity.
      expect(await spool.recover(owner, event.deviceId, 1)).toEqual([event]);
    } finally {
      workspace.cleanup();
    }
  });

  it('keeps receipt-refused captures unpublished and resumes identical artifacts after restart', async () => {
    const workspace = createTempWorkspace('lilka-spool-receipt-quota-');
    const directory = workspace.root;
    try {
      const owner = randomUUID();
      const spool = new HistoryDesktopSpool(directory);
      const event = CapturedHistorySchema.parse({
        deviceId: randomUUID(),
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date().toISOString(),
        localDate: '2026-09-08',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Synthetic evidence',
        accessibilityAvailable: true,
        screenshot: { mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF3sAAAAASUVORK5CYII=' },
      });
      const { screenshot, ...text } = event;
      const partialBudget = Buffer.byteLength(JSON.stringify(text)) + Buffer.byteLength(JSON.stringify(screenshot));
      await expect(spool.stage(owner, event, partialBudget)).rejects.toMatchObject({ code: 'HISTORY_STORAGE_CAPACITY' });
      const root = join(directory, 'computer-history', owner, 'desktop-pending');
      const names = (await readdir(root)).sort();
      expect(names).toEqual([`${event.sessionId}-0.events.json`, `${event.sessionId}-0.image.json`]);
      const original = await Promise.all(names.map((name) => readFile(join(root, name), 'utf8')));
      const restarted = new HistoryDesktopSpool(directory);
      expect(await restarted.recover(owner, event.deviceId, 1)).toEqual([]);
      await expect(restarted.stage(owner, event, partialBudget)).rejects.toMatchObject({ code: 'HISTORY_STORAGE_CAPACITY' });
      expect(await Promise.all(names.map((name) => readFile(join(root, name), 'utf8')))).toEqual(original);
      await restarted.stage(owner, event, partialBudget + 1024);
      expect(await restarted.recover(owner, event.deviceId, 1)).toEqual([event]);
      expect(await readdir(root)).toHaveLength(3);
      expect(await Promise.all(names.map((name) => readFile(join(root, name), 'utf8')))).toEqual(original);
      await restarted.acknowledge(owner, event);
      expect(await readdir(root)).toEqual([]);
    } finally {
      workspace.cleanup();
    }
  });

  it('continues offline retention for another owner after a malformed saved policy', async () => {
    const workspace = createTempWorkspace('lilka-spool-owner-retention-');
    const directory = workspace.root;
    try {
      const spool = new HistoryDesktopSpool(directory);
      const broken = randomUUID();
      const valid = randomUUID();
      for (const owner of [broken, valid]) await spool.saveRetentionPolicy(owner, { screenshotDays: 7, textDays: 30 });
      await writeFile(join(directory, 'computer-history', broken, 'desktop-retention.json'), '{invalid');
      const event = CapturedHistorySchema.parse({
        deviceId: randomUUID(),
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date(Date.now() - 31 * 86400000).toISOString(),
        localDate: '2026-08-08',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Old synthetic event',
        accessibilityAvailable: true,
      });
      await spool.stage(valid, event);
      await expect(spool.expireOffline()).rejects.toThrow('partially pending');
      expect(await spool.recover(valid, event.deviceId, event.policyVersion)).toEqual([]);
      expect(await readFile(join(directory, 'computer-history', broken, 'desktop-retention.json'), 'utf8')).toBe('{invalid');
      await spool.saveRetentionPolicy(broken, { screenshotDays: 7, textDays: 30 });
      expect(await spool.expireOffline()).toBe(0);
      const redirectedOwner = randomUUID();
      const outside = new HistoryDesktopSpool(join(directory, 'outside'));
      await outside.saveRetentionPolicy(redirectedOwner, { screenshotDays: 7, textDays: 30 });
      await outside.stage(redirectedOwner, event);
      await symlink(join(directory, 'outside', 'computer-history', redirectedOwner), join(directory, 'computer-history', redirectedOwner), 'dir');
      await spool.stage(valid, { ...event, sequence: 1 });
      await expect(spool.expireOffline()).rejects.toThrow('partially pending');
      expect(await spool.recover(valid, event.deviceId, 1)).toEqual([]);
      expect(await outside.recover(redirectedOwner, event.deviceId, 1)).toEqual([event]);
    } finally {
      workspace.cleanup();
    }
  });

  it('serializes competing admissions across spool instances without poisoning retries', async () => {
    const workspace = createTempWorkspace('lilka-spool-competing-');
    const directory = workspace.root;
    try {
      const owner = randomUUID();
      const first = new HistoryDesktopSpool(directory, 16000);
      const second = new HistoryDesktopSpool(directory, 16000);
      const event = CapturedHistorySchema.parse({
        deviceId: randomUUID(),
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date().toISOString(),
        localDate: '2026-09-08',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'x'.repeat(6000),
        accessibilityAvailable: true,
      });
      const next = { ...event, sequence: 1 };
      const results = await Promise.allSettled([first.stage(owner, event), second.stage(owner, next)]);
      expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
      expect(await second.recover(owner, event.deviceId, 1)).toEqual([event]);
      await first.acknowledge(owner, event);
      await second.stage(owner, next);
      expect(await first.recover(owner, event.deviceId, 1)).toEqual([next]);
    } finally {
      workspace.cleanup();
    }
  });

  it('bounds serialized payloads waiting for staging and releases reservations after completion', async () => {
    const workspace = createTempWorkspace('lilka-spool-queue-budget-');
    const directory = workspace.root;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending: Promise<void>[] = [];
    try {
      const owner = randomUUID();
      const spool = new HistoryDesktopSpool(directory, 16000);
      (spool as any).stageSerial = async () => gate;
      const event = CapturedHistorySchema.parse({
        deviceId: randomUUID(),
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date().toISOString(),
        localDate: '2026-09-08',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'x'.repeat(6000),
        accessibilityAvailable: true,
      });
      pending.push(spool.stage(owner, event), spool.stage(owner, { ...event, sequence: 1 }));
      await expect(spool.stage(owner, { ...event, sequence: 2 })).rejects.toThrow('staging storage budget');
      release();
      await Promise.all(pending);
      await spool.stage(owner, { ...event, sequence: 2 });
      (spool as any).stageSerial = async () => {
        throw new Error('Synthetic filesystem failure');
      };
      const failed = await Promise.allSettled([spool.stage(owner, event), spool.stage(owner, { ...event, sequence: 1 })]);
      expect(failed.map((result) => result.status)).toEqual(['rejected', 'rejected']);
      (spool as any).stageSerial = async () => {};
      const retried = await Promise.allSettled([spool.stage(owner, event), spool.stage(owner, { ...event, sequence: 1 })]);
      expect(retried.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
      expect(await readdir(directory)).toEqual([]);
    } finally {
      release();
      await Promise.allSettled(pending);
      workspace.cleanup();
    }
  });

  it('counts owner-root server artifacts against desktop capture admission', async () => {
    const workspace = createTempWorkspace('lilka-spool-owner-quota-');
    const directory = workspace.root;
    try {
      const owner = randomUUID();
      const root = join(directory, 'computer-history', owner);
      await mkdir(root, { recursive: true, mode: 0o700 });
      await writeFile(join(root, 'server.events.json'), 'x'.repeat(1024), { mode: 0o600 });
      const event = CapturedHistorySchema.parse({
        deviceId: randomUUID(),
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date().toISOString(),
        localDate: '2026-09-08',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Synthetic capture',
        accessibilityAvailable: true,
      });
      const spool = new HistoryDesktopSpool(directory);
      const error = await spool.stage(owner, event, 1024).then(
        () => null,
        (caught) => caught,
      );
      expect(error?.code).toBe('HISTORY_STORAGE_CAPACITY');
      expect(await spool.recover(owner, event.deviceId, 1)).toEqual([]);
      expect(await readFile(join(root, 'server.events.json'), 'utf8')).toBe('x'.repeat(1024));
    } finally {
      workspace.cleanup();
    }
  });

  it('expires old pending captures after the admission quota is reduced', async () => {
    const workspace = createTempWorkspace('lilka-spool-quota-reduction-');
    const directory = workspace.root;
    try {
      const principal = randomUUID();
      const now = Date.now();
      const event = CapturedHistorySchema.parse({
        deviceId: randomUUID(),
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date(now - 31 * 86400000).toISOString(),
        localDate: '2026-08-08',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'x'.repeat(6000),
        accessibilityAvailable: true,
      });
      await new HistoryDesktopSpool(directory).stage(principal, event);
      const reduced = new HistoryDesktopSpool(directory, 4096);
      await expect(reduced.stage(principal, { ...event, sequence: 1 })).rejects.toThrow('storage budget');
      expect(await reduced.expire(principal, { screenshotDays: 7, textDays: 30 }, now)).toBe(1);
      expect(await readdir(join(directory, 'computer-history', principal, 'desktop-pending'))).toEqual([]);
    } finally {
      workspace.cleanup();
    }
  });

  it('bounds receipt reads independently of the aggregate outbox quota without deleting evidence', async () => {
    const workspace = createTempWorkspace('lilka-spool-read-limit-');
    const directory = workspace.root;
    try {
      const principal = randomUUID();
      const event = CapturedHistorySchema.parse({
        deviceId: randomUUID(),
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date().toISOString(),
        localDate: '2026-09-07',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Retained',
        accessibilityAvailable: true,
      });
      const spool = new HistoryDesktopSpool(directory);
      await spool.stage(principal, event);
      const root = join(directory, 'computer-history', principal, 'desktop-pending');
      const path = join(root, `${event.sessionId}-0.receipt.json`);
      const original = await readFile(path, 'utf8');
      // Valid JSON with padding is still too large for a receipt, but below the outbox quota.
      await writeFile(path, original + ' '.repeat(1024));
      await expect(spool.recover(principal, event.deviceId, 1)).rejects.toThrow();
      await expect(spool.expire(principal, { screenshotDays: 7, textDays: 30 })).rejects.toThrow();
      expect(await readFile(join(root, `${event.sessionId}-0.events.json`), 'utf8')).toContain('Retained');
      await writeFile(path, original);
      expect(await spool.recover(principal, event.deviceId, 1)).toEqual([event]);
    } finally {
      workspace.cleanup();
    }
  });

  it('expires pending images before text, preserves receipt identity and prunes revoked generations without replay', async () => {
    const workspace = createTempWorkspace('lilka-spool-retention-');
    const directory = workspace.root;
    try {
      const principal = randomUUID();
      const now = Date.now();
      const event = CapturedHistorySchema.parse({
        deviceId: randomUUID(),
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date(now - 8 * 86_400_000).toISOString(),
        localDate: '2026-09-07',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Retained text',
        accessibilityAvailable: true,
        screenshot: { mimeType: 'image/png', data: 'iVBORw0KGgo=' },
      });
      const spool = new HistoryDesktopSpool(directory);
      await spool.stage(principal, event);
      const root = join(directory, 'computer-history', principal, 'desktop-pending');
      expect(await spool.expire(principal, { screenshotDays: 7, textDays: 30 }, now)).toBe(1);
      expect((await readdir(root)).some((name) => name.endsWith('.image.json'))).toBe(false);
      const { screenshot, ...text } = event;
      expect(await spool.recover(principal, event.deviceId, 1)).toEqual([text]);
      expect(await spool.expiredImageHash(principal, event)).toBe(createHash('sha256').update(JSON.stringify(event)).digest('hex'));
      expect(await spool.recover(principal, event.deviceId, 2)).toEqual([]);
      await expect(spool.stage(principal, event)).rejects.toThrow('expired');
      // A crash after marker publication but before unlink must not restore imagery.
      await writeFile(join(root, `${event.sessionId}-0.image.json`), JSON.stringify(screenshot));
      await spool.expire(principal, { screenshotDays: 7, textDays: 30 }, now);
      expect((await readdir(root)).some((name) => name.endsWith('.image.json'))).toBe(false);
      await spool.expire(principal, { screenshotDays: 7, textDays: 30 }, now + 23 * 86_400_000);
      expect(await readdir(root)).toEqual([]);
    } finally {
      workspace.cleanup();
    }
  });

  it('resolves the desktop addon from the packaged runtime resources as well as the standalone server layout', () => {
    const resources = join(tmpdir(), 'Lilka.app', 'Contents', 'Resources');
    expect(harnessNativeCandidates(join(tmpdir(), 'Lilka.app', 'Contents', 'MacOS', 'Lilka'), '/fixture/module', resources)[0]).toBe(
      join(resources, 'runtime', 'native', 'harness-fs.node'),
    );
    expect(harnessNativeCandidates(join(resources, 'runtime', 'bin', 'bun'), '/fixture/module')[0]).toBe(
      join(resources, 'runtime', 'native', 'harness-fs.node'),
    );
  });

  it('maintains saved retention after restart without capture consent or a server connection', async () => {
    const workspace = createTempWorkspace('lilka-spool-offline-');
    const directory = workspace.root;
    try {
      const principal = randomUUID();
      const now = Date.now();
      const spool = new HistoryDesktopSpool(directory);
      const event = CapturedHistorySchema.parse({
        deviceId: randomUUID(),
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date(now - 31 * 86_400_000).toISOString(),
        localDate: '2026-09-07',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Expired',
        accessibilityAvailable: true,
      });
      await spool.stage(principal, event);
      await spool.saveRetentionPolicy(principal, { screenshotDays: 7, textDays: 30 });
      const policyPath = join(directory, 'computer-history', principal, 'desktop-retention.json');
      expect(JSON.parse(await readFile(policyPath, 'utf8'))).toEqual({ principalId: principal, screenshotDays: 7, textDays: 30 });
      const restarted = new HistoryDesktopSpool(directory);
      expect(await restarted.expireOffline(now)).toBe(1);
      expect(await restarted.recover(principal, event.deviceId, 1)).toEqual([]);
      await writeFile(policyPath, JSON.stringify({ principalId: randomUUID(), screenshotDays: 7, textDays: 30 }));
      await expect(restarted.expireOffline(now)).rejects.toThrow('partially pending');
    } finally {
      workspace.cleanup();
    }
  });

  it('applies retention to private artifacts left before receipt publication without making them deliverable', async () => {
    const workspace = createTempWorkspace('lilka-spool-unpublished-');
    const directory = workspace.root;
    try {
      const principal = randomUUID();
      const now = Date.now();
      const event = CapturedHistorySchema.parse({
        deviceId: randomUUID(),
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date(now - 8 * 86_400_000).toISOString(),
        localDate: '2026-09-07',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Unpublished',
        accessibilityAvailable: true,
        screenshot: { mimeType: 'image/png', data: 'iVBORw0KGgo=' },
      });
      const spool = new HistoryDesktopSpool(directory);
      await spool.stage(principal, event);
      const root = join(directory, 'computer-history', principal, 'desktop-pending');
      const key = `${event.sessionId}-0`;
      await rm(join(root, `${key}.receipt.json`));
      expect(await spool.expire(principal, { screenshotDays: 7, textDays: 30 }, now)).toBe(1);
      expect(await readdir(root)).toEqual([`${key}.events.json`]);
      expect(await spool.recover(principal, event.deviceId, 1)).toEqual([]);
      expect(await spool.expire(principal, { screenshotDays: 7, textDays: 30 }, now + 23 * 86_400_000)).toBe(1);
      expect(await readdir(root)).toEqual([]);
    } finally {
      workspace.cleanup();
    }
  });

  it('durably stages private text/images, recovers only matching consent and finishes interrupted acknowledgments', async () => {
    const workspace = createTempWorkspace('lilka-desktop-spool-');
    const directory = workspace.root;
    try {
      const principal = randomUUID();
      const deviceId = randomUUID();
      const event: CapturedHistory = {
        deviceId,
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date().toISOString(),
        localDate: '2026-09-07',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Private synthetic evidence',
        accessibilityAvailable: true,
        screenshot: { mimeType: 'image/png', data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64') },
      };
      const spool = new HistoryDesktopSpool(directory);
      await spool.stage(principal, event);
      await spool.stage(principal, event);
      const root = join(directory, 'computer-history', principal, 'desktop-pending');
      const key = `${event.sessionId}-0`;
      expect(await readdir(root)).toHaveLength(3);
      if (process.platform !== 'win32') expect((await stat(root)).mode & 0o777).toBe(0o700);
      expect(await readFile(join(root, `${key}.events.json`), 'utf8')).not.toContain(event.screenshot!.data);
      const restarted = new HistoryDesktopSpool(directory);
      expect(await restarted.recover(principal, deviceId, 1)).toEqual([event]);
      expect(await restarted.recover(principal, deviceId, 2)).toEqual([]);
      expect(await restarted.recover(randomUUID(), deviceId, 1)).toEqual([]);
      expect(await readdir(root)).toHaveLength(3);
      await expect(spool.stage(principal, { ...event, text: 'Conflicting evidence' })).rejects.toThrow('identity conflict');
      // Simulate interruption before receipt publication, then finish the same write.
      await rm(join(root, `${key}.receipt.json`));
      expect(await restarted.recover(principal, deviceId, 1)).toEqual([]);
      await spool.stage(principal, event);
      expect(await restarted.recover(principal, deviceId, 1)).toEqual([event]);
      // The acknowledgment marker is written before any private artifact is unlinked.
      await writeFile(join(root, `${key}.acked.json`), '{}', { mode: 0o600 });
      expect(await restarted.recover(principal, deviceId, 1)).toEqual([]);
      expect(await readdir(root)).toEqual([]);
      await restarted.stage(principal, event);
      await restarted.acknowledge(principal, event);
      expect(await readdir(root)).toEqual([]);
    } finally {
      workspace.cleanup();
    }
  });

  it('rejects corrupted evidence and bounded-storage overflow without erasing existing pending captures', async () => {
    const workspace = createTempWorkspace('lilka-desktop-spool-');
    const directory = workspace.root;
    try {
      const principal = randomUUID();
      const deviceId = randomUUID();
      const event: CapturedHistory = {
        deviceId,
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date().toISOString(),
        localDate: '2026-09-07',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Evidence',
        accessibilityAvailable: true,
      };
      const spool = new HistoryDesktopSpool(directory);
      await spool.stage(principal, event);
      const root = join(directory, 'computer-history', principal, 'desktop-pending');
      await expect(new HistoryDesktopSpool(directory, 4096).stage(principal, { ...event, sequence: 1 })).rejects.toThrow('storage budget');
      expect(await readdir(root)).toHaveLength(2);
      await writeFile(join(root, `${event.sessionId}-0.events.json`), '{}');
      await expect(spool.recover(principal, deviceId, 1)).rejects.toThrow('integrity');
    } finally {
      workspace.cleanup();
    }
  });
});

describe('history-status-delivery', () => {
  it('delivers a durable diagnostic through HTTP and reconciles a lost receipt without duplication', async () => {
    const workspace = createTempWorkspace('lilka-status-delivery-');
    const directory = workspace.root;
    const db = await new DataSource({
      type: 'sqlite',
      database: join(directory, 'test.sqlite'),
      entities: [HistorySettingEntity],
      synchronize: true,
    }).initialize();
    let server: ReturnType<typeof Bun.serve> | undefined;
    const host = process as NodeJS.Process & { resourcesPath?: string };
    const previousResources = host.resourcesPath;
    try {
      if (process.env.LILKA_CHECKPOINT_NATIVE_BINARY) {
        await mkdir(join(directory, 'runtime/native'), { recursive: true });
        await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY, join(directory, 'runtime/native/harness-fs.node'));
        host.resourcesPath = directory;
      }
      await db.query(HISTORY_CAPTURE_STATUS_TABLE);
      const principalId = randomUUID();
      const deviceId = randomUUID();
      const token = 'a'.repeat(64);
      const setting = await db.getRepository(HistorySettingEntity).save({
        principalId,
        scopeId: principalId,
        scopeType: 'user',
        deviceId,
        version: 1,
        policy: HistoryPolicySchema.parse({ enabled: true }),
        rules: [],
        enabledAfter: new Date(),
      });
      const history = new HistoryService(db, {} as any, {} as any);
      history.principal = async () => principalId;
      const controller = new HistoryCaptureController(history, { token } as any);
      let loseReceipt = true;
      // Real socket and controller, but intentionally not a full Nest bootstrap.
      server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(request) {
          if (request.method !== 'POST' || new URL(request.url).pathname !== '/history-capture/status') return new Response(null, { status: 404 });
          try {
            const result = await controller.status(
              request.headers.get('x-lilka-history-token') ?? undefined,
              await request.json(),
              request.headers.get('origin') ?? undefined,
              request.headers.get('sec-fetch-site') ?? undefined,
            );
            if (loseReceipt) {
              loseReceipt = false;
              return new Response(null, { status: 503 });
            }
            return Response.json(result);
          } catch {
            return new Response(null, { status: 403 });
          }
        },
      });
      const url = `http://127.0.0.1:${server.port}/history-capture/status`;
      const event = {
        id: randomUUID(),
        deviceId,
        sessionId: randomUUID(),
        policyVersion: 1,
        observedAt: new Date().toISOString(),
        state: 'permission-required' as const,
      };
      const send = async (value: typeof event) => {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-lilka-history-token': token },
          body: JSON.stringify(value),
        });
        return response.ok ? ((await response.json()) as { id: string }) : null;
      };
      const queue = new HistoryStatusOutbox(directory);
      await queue.stage(principalId, event);
      await queue.drain(principalId, deviceId, 1, send as any);
      expect(await listHistoryCaptureStatuses(db.manager, principalId)).toHaveLength(1);
      const pendingRoot = join(directory, 'computer-history', principalId, 'desktop-status-pending');
      expect(await readdir(pendingRoot)).toHaveLength(1);
      await new HistoryStatusOutbox(directory).drain(principalId, deviceId, 1, send as any);
      expect(await readdir(pendingRoot)).toEqual([]);
      const rows = await listHistoryCaptureStatuses(db.manager, principalId);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.id).toBe(event.id);
      expect(rows[0]?.state).toBe('permission-required');
      await db.getRepository(HistorySettingEntity).update(setting.id, { version: 2 });
      expect(await send({ ...event, id: randomUUID() })).toBeNull();
      expect(await listHistoryCaptureStatuses(db.manager, principalId)).toHaveLength(1);
    } finally {
      if (previousResources === undefined) delete host.resourcesPath;
      else host.resourcesPath = previousResources;
      await server?.stop(true);
      await db.destroy();
      workspace.cleanup();
    }
  });
});

describe('history-status-outbox', () => {
  it('retains diagnostic identity across restart and sends only current device consent', async () => {
    const workspace = createTempWorkspace('lilka-status-outbox-');
    const directory = workspace.root;
    const host = process as NodeJS.Process & { resourcesPath?: string };
    const previous = host.resourcesPath;
    try {
      if (process.env.LILKA_CHECKPOINT_NATIVE_BINARY) {
        await mkdir(join(directory, 'runtime/native'), { recursive: true });
        await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY, join(directory, 'runtime/native/harness-fs.node'));
        host.resourcesPath = directory;
      }
      const owner = randomUUID();
      const deviceId = randomUUID();
      const event = {
        id: randomUUID(),
        deviceId,
        sessionId: randomUUID(),
        policyVersion: 1,
        observedAt: new Date().toISOString(),
        state: 'unavailable' as const,
      };
      const outbox = new HistoryStatusOutbox(directory);
      const denied = await outbox.stage(owner, event, 1000, 1).then(
        () => null,
        (error) => error,
      );
      expect(denied.code).toBe('HISTORY_STORAGE_CAPACITY');
      expect(await readdir(join(directory, 'computer-history', owner, 'desktop-status-pending'))).toEqual([]);
      await outbox.stage(owner, event, 1000);
      await outbox.stage(owner, event, 2000);
      await expect(outbox.stage(owner, { ...event, state: 'paused' })).rejects.toThrow('identity conflict');
      const restarted = new HistoryStatusOutbox(directory);
      const lock = join(directory, 'computer-history', owner, '.history-quota.lock');
      const artifact = join(directory, 'computer-history', owner, 'desktop-status-pending', `${event.id}.status.json`);
      const original = await readFile(artifact, 'utf8');
      await writeFile(lock, 'invalid');
      await expect(restarted.stage(owner, event, 3000)).rejects.toThrow('Invalid history lock file');
      await writeFile(lock, '');
      await restarted.stage(owner, event, 4000, 0);
      expect(await readFile(artifact, 'utf8')).toBe(original);
      expect(JSON.parse(original).stagedAt).toBe(1000);
      let calls = 0;
      const lose = async (actual: typeof event) => {
        calls++;
        expect(actual).toEqual(event);
        return null;
      };
      await restarted.drain(owner, randomUUID(), 1, lose as any);
      await restarted.drain(owner, deviceId, 2, lose as any);
      expect(calls).toBe(0);
      await restarted.drain(owner, deviceId, 1, lose as any);
      const root = join(directory, 'computer-history', owner, 'desktop-status-pending');
      expect(await readdir(root)).toEqual([`${event.id}.status.json`]);
      await restarted.drain(owner, deviceId, 1, async (actual) => ({ id: actual.id }));
      expect(await readdir(root)).toEqual([]);
      await restarted.stage(owner, event, 1000);
      await restarted.expire(owner, 1, 86_401_000);
      expect(await readdir(root)).toEqual([]);
    } finally {
      if (previous === undefined) delete host.resourcesPath;
      else host.resourcesPath = previous;
      workspace.cleanup();
    }
  });
});
