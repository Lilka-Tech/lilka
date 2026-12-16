import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { DataSource } from 'typeorm';
import { historyLinuxContext } from '@/client/lilka/electron/history-linux-context';
import { HistoryTriggerContract } from '@/server/lilka/memories/domain/contracts/history-trigger.contract';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HistoryTriggerService } from '@/server/lilka/memories/domain/services/history-trigger.service';
import { isolateMemoryProcess } from '@/server/lilka/memories/domain/services/memory-process-isolation';
import { CronTickHandlerContract } from '@/server/lilka/scheduler/domain/contracts/cron-tick-handler.contract';
import { CronJobManagerService } from '@/server/lilka/scheduler/domain/services/cron-job-manager.service';
import { NodeCronScheduleAdapter } from '@/server/lilka/scheduler/outbound/adapters/node-cron-schedule.adapter';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRepository } from '@/server/lilka/triggers/domain/repositories/trigger.repository';
import { TriggerScopePolicyService } from '@/server/lilka/triggers/domain/services/trigger-scope-policy.service';
import { FireCronTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-cron-trigger.use-case';
import { TriggerRuntimeRegistrationAdapter } from '@/server/lilka/triggers/outbound/adapters/trigger-runtime-registration.adapter';
import { LinuxAccessibilityProvider } from '@/server/shared/accessibility/linux-accessibility.provider';
import { historySegmentIdentity } from '@/server/shared/helpers/history-segment-identity';

describe('history-packaged-native', () => {
  const runtime = process.env.LILKA_HISTORY_PACKAGED_RUNTIME;

  it.skipIf(!runtime)('loads the shipped native addon and enforces read budgets on private artifacts', async () => {
    const native = createRequire(import.meta.url)(resolve(runtime!, 'native/harness-fs.node')) as {
      harnessIo(root: string, path: string, operation: string, content: string, immutable: boolean, temporary: string): Promise<string>;
    };
    const directory = await mkdtemp(join(tmpdir(), 'lilka-packaged-native-'));
    const call = async (path: string, operation: string, content = '') =>
      JSON.parse(await native.harnessIo(directory, path, operation, content, false, `${crypto.randomUUID()}.tmp`));
    try {
      expect((await call('.', 'ensurePrivateRoot')).error).toBeUndefined();
      expect((await call('evidence.json', 'write', '"synthetic"')).error).toBeUndefined();
      expect((await call('evidence.json', 'readBounded', '11')).value).toBe('"synthetic"');
      expect((await call('evidence.json', 'readBounded', '10')).error).toBeTruthy();
      expect((await call('evidence.json', 'readBounded', '0')).error).toBeTruthy();
      expect((await call('evidence.json', 'readBounded', String(16 * 1024 * 1024 + 1))).error).toBeTruthy();
      expect((await call('evidence.json', 'readBounded', '11')).value).toBe('"synthetic"');
      expect((await call('evidence.json', 'replaceChecked', JSON.stringify({ expected: '"synthetic"', replacement: '"redacted"' }))).error).toBeUndefined();
      expect((await call('evidence.json', 'readBounded', '11')).value).toBe('"redacted"');
      expect((await call('evidence.json', 'replaceChecked', JSON.stringify({ expected: '"synthetic"', replacement: '"stale"' }))).error).toBeTruthy();
      expect((await call('evidence.json', 'readBounded', '11')).value).toBe('"redacted"');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe('history-linux-accessibility', () => {
  it.skipIf(process.platform !== 'linux' || process.env.LILKA_HISTORY_LINUX_AX !== '1')(
    'reads a real synthetic GTK window through AT-SPI without exposing password text',
    async () => {
      const run = promisify(execFile);
      const fixture = spawn(
        '/usr/bin/python3',
        [
          '-c',
          `import gi
gi.require_version('Gtk','3.0')
from gi.repository import Gtk, GLib
window=Gtk.Window(title='Lilka synthetic AX fixture')
box=Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
window.add(box)
entry=Gtk.Entry(); entry.set_text('SYNTHETIC_VISIBLE_NOTE'); box.pack_start(entry,True,True,0)
password=Gtk.Entry(); password.set_visibility(False); password.set_text('SYNTHETIC_SECRET_MUST_NOT_APPEAR'); box.pack_start(password,True,True,0)
window.connect('destroy',Gtk.main_quit)
window.show_all(); window.present()
GLib.timeout_add_seconds(25,Gtk.main_quit)
Gtk.main()
`,
        ],
        { stdio: 'ignore', env: { ...process.env, NO_AT_BRIDGE: '0' } },
      );
      const exited = new Promise<void>((resolveExit) => fixture.once('exit', () => resolveExit()));
      try {
        let windowId: string | undefined;
        for (let attempt = 0; attempt < 20 && !windowId; attempt++) {
          try {
            windowId = (await run('xdotool', ['search', '--name', '^Lilka synthetic AX fixture$'], { timeout: 1000 })).stdout.trim().split('\n')[0];
          } catch {
            await new Promise((resolveWait) => setTimeout(resolveWait, 100));
          }
        }
        expect(windowId).toBeTruthy();
        await run('xdotool', ['windowactivate', '--sync', windowId!], { timeout: 3000 });
        const context = await historyLinuxContext(`window:${windowId}:0`, { sessionType: 'x11' });
        expect(context).toMatchObject({ windowId: Number(windowId), pid: fixture.pid, title: 'Lilka synthetic AX fixture' });
        expect(context?.appId).toMatch(/^\/usr\/bin\/python/);
        expect(await historyLinuxContext(`window:${windowId}:0`, { sessionType: 'wayland' })).toBeNull();
        const provider = new LinuxAccessibilityProvider(run);
        await expect(provider.getTree(undefined, 8, { pid: fixture.pid!, title: 'Wrong window' })).resolves.toMatchObject({
          ok: false,
          coverageIncomplete: true,
        });
        await expect(provider.getTree(undefined, 8, { pid: 1, title: 'Lilka synthetic AX fixture' })).resolves.toMatchObject({
          ok: false,
          coverageIncomplete: true,
        });
        let result = await provider.getTree(undefined, 8, context!);
        for (let attempt = 0; attempt < 10 && !result.ok && result.error === 'AT-SPI active window unavailable'; attempt++) {
          await new Promise((resolveWait) => setTimeout(resolveWait, 100));
          result = await provider.getTree(undefined, 8, context!);
        }
        expect(result).toMatchObject({ ok: true });
        expect(JSON.stringify(result)).toContain('SYNTHETIC_VISIBLE_NOTE');
        expect(JSON.stringify(result)).not.toContain('SYNTHETIC_SECRET_MUST_NOT_APPEAR');
        expect(JSON.stringify(result).toLowerCase()).toContain('secure');
      } finally {
        fixture.kill('SIGTERM');
        await exited;
      }
    },
    30_000,
  );
});

describe('history-linux-isolation', () => {
  it.skipIf(process.platform !== 'linux' || process.env.LILKA_HISTORY_LINUX_ISOLATION !== '1')(
    'enforces the current launcher on a process and its descendant',
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'lilka-linux-isolation-'));
      try {
        const scope = join(root, 'owned');
        const foreign = join(root, 'foreign.txt');
        await mkdir(scope);
        await writeFile(foreign, 'FOREIGN_UNCHANGED');
        const probe = `import json, os\np=${JSON.stringify(foreign)}\nr=[]\nfor mode in ['r','w']:\n try:\n  f=open(p,mode); f.close(); r.append(False)\n except PermissionError: r.append(True)\nprint(json.dumps(r))`;
        const code = `import subprocess,sys\n${probe}\nresult=subprocess.run([sys.executable,'-c',${JSON.stringify(probe)}],capture_output=True,text=True,check=True)\nprint(result.stdout.strip())\nopen('owned.txt','w').write('OWNED_ALLOWED')`;
        const isolated = isolateMemoryProcess({ backend: 'operational', installRoot: '/usr', command: '/usr/bin/python3' } as any, scope, ['-c', code]);
        const result = spawnSync(isolated.command, isolated.args, {
          cwd: isolated.cwd,
          env: isolated.env,
          encoding: 'utf8',
          timeout: 10_000,
          maxBuffer: 64 * 1024,
        });
        expect(result.error).toBeUndefined();
        expect(result.status).toBe(0);
        expect(
          result.stdout
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line)),
        ).toEqual([
          [true, true],
          [true, true],
        ]);
        expect(await readFile(foreign, 'utf8')).toBe('FOREIGN_UNCHANGED');
        expect(await readFile(join(scope, 'owned.txt'), 'utf8')).toBe('OWNED_ALLOWED');
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );
});

describe('history-scheduled-restart', () => {
  it.skipIf(process.env.LILKA_HISTORY_CRON_TEST !== '1')(
    'rebuilds persisted consent after database reopen and dispatches on the real minute clock',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'history-cron-restart-'));
      const options = {
        type: 'sqlite' as const,
        database: join(directory, 'fixture.db'),
        entities: [CurationBatchEntity, HistorySettingEntity, TriggerEntity],
      };
      let db = await new DataSource({ ...options, synchronize: true }).initialize();
      let manager: CronJobManagerService | undefined;
      let deadline: ReturnType<typeof setTimeout> | undefined;
      try {
        const owner = randomUUID();
        let principal = owner;
        const setting = await db.getRepository(HistorySettingEntity).save({
          principalId: owner,
          scopeType: 'user',
          scopeId: owner,
          deviceId: randomUUID(),
          version: 1,
          policy: HistoryPolicySchema.parse({}),
          chroniclesEnabled: false,
          rules: [],
          enabledAfter: new Date(0),
        });
        const id = randomUUID();
        const key = randomUUID();
        await db.getRepository(CurationBatchEntity).save({
          id,
          batchKey: key,
          purpose: 'memory',
          state: 'pending',
          sources: [],
          authority: {
            principalId: owner,
            batchId: id,
            policyVersion: 1,
            capturePolicyVersion: 1,
            target: { type: MemoryStoreScopeType.USER, id: owner },
            reassessment: { deletionId: randomUUID(), writeId: randomUUID() },
          },
          reassessmentResumeConsent: {
            version: 1,
            principalId: owner,
            batchId: id,
            batchKey: key,
            policyVersion: 1,
            capturePolicyVersion: 1,
            authorizedAt: new Date().toISOString(),
          },
        });
        await db.destroy();
        db = await new DataSource({ ...options, synchronize: false }).initialize();
        expect(await db.getRepository(TriggerEntity).count()).toBe(0);
        const history = { principal: async () => principal, setting: async () => db.getRepository(HistorySettingEntity).findOneByOrFail({ id: setting.id }) };
        const errors: unknown[] = [];
        const logger = { info() {}, debug() {}, warn() {}, error: (value: unknown) => errors.push(value) } as any;
        const bindings = new Map<unknown, unknown>();
        const modules = {
          get: (token: unknown) => {
            if (!bindings.has(token)) throw new Error('Missing test binding');
            return bindings.get(token);
          },
        } as any;
        const curation = new HistoryCurationService(db, history as any, {} as any, modules, {} as any);
        const dispatched: string[] = [];
        // Execution body remains synthetic: this test proves the actual clock and
        // routing/authorization, not model/provider execution.
        curation.run = async (_project, batchId) => {
          if (batchId) {
            dispatched.push(batchId);
            await db.getRepository(CurationBatchEntity).update(batchId, { state: 'completed' });
          }
          return { processed: 0 };
        };
        bindings.set(HistoryCurationService, curation);
        const triggers = new HistoryTriggerService(db, history as any, modules);
        bindings.set(HistoryTriggerContract, triggers);
        const repository = new TriggerRepository(logger, db.getRepository(TriggerEntity));
        const scope = new TriggerScopePolicyService({} as any, {} as any, {} as any, {} as any, modules);
        const fire = new FireCronTriggerUseCase(logger, repository, {} as any, {} as any, {} as any, modules, scope);
        let resolveTick!: () => void;
        let rejectTick!: (error: unknown) => void;
        const tick = new Promise<void>((resolveWait, rejectWait) => {
          resolveTick = resolveWait;
          rejectTick = rejectWait;
        });
        bindings.set(CronTickHandlerContract, {
          handle: async (event: Parameters<typeof fire.handle>[0]) => {
            try {
              await fire.handle(event);
              if (dispatched.length) resolveTick();
            } catch (error) {
              rejectTick(error);
            }
          },
        });
        manager = new CronJobManagerService(logger, new NodeCronScheduleAdapter(logger), modules);
        const inactiveRegistry = { unregister() {} } as any;
        const registration = new TriggerRuntimeRegistrationAdapter(logger, repository, inactiveRegistry, manager, inactiveRegistry, scope);
        bindings.set(TriggerRuntimeNotifierContract, registration);
        await triggers.sync();
        const trigger = await db.getRepository(TriggerEntity).findOneByOrFail({ id: setting.id });
        principal = randomUUID();
        await expect(triggers.assertRunnable(trigger)).rejects.toThrow('owner');
        principal = owner;
        await registration.syncRuntime();
        expect(trigger.cronExpression).toBe('* * * * *');
        deadline = setTimeout(() => rejectTick(new Error('Real minute tick did not dispatch')), 70_000);
        await tick;
        expect(dispatched).toEqual([id]);
        expect((await db.getRepository(TriggerEntity).findOneByOrFail({ id: setting.id })).isActive).toBe(false);
        expect((await db.getRepository(HistorySettingEntity).findOneByOrFail({ id: setting.id })).policy.enabled).toBe(false);
        expect(errors).toEqual([]);
      } finally {
        if (deadline) clearTimeout(deadline);
        manager?.onApplicationShutdown();
        if (db.isInitialized) await db.destroy();
        await rm(directory, { recursive: true, force: true });
      }
    },
    80_000,
  );
});

describe('history-observer-timing', () => {
  // Run in its own bounded Bun process: this replaces the Electron host only.
  const getSources = mock(async () => []);
  const powerOn = mock(() => {});
  const powerRemove = mock(() => {});
  let idle = 0;
  let coverageIncomplete = false;
  let browserOrigin: string | null = null;
  let readBrowserOrigin = async () => browserOrigin;
  let readDocumentPath = async (): Promise<string | null> => null;
  const enabled = process.env.LILKA_HISTORY_OBSERVER_TEST === '1';
  const host = process as NodeJS.Process & { resourcesPath?: string };
  const previousResources = host.resourcesPath;
  let nativeDirectory: string | undefined;

  beforeAll(async () => {
    if (!enabled || !process.env.LILKA_CHECKPOINT_NATIVE_BINARY) return;
    nativeDirectory = await mkdtemp(join(tmpdir(), 'lilka-observer-native-'));
    await mkdir(join(nativeDirectory, 'runtime/native'), { recursive: true });
    await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY, join(nativeDirectory, 'runtime/native/harness-fs.node'));
    host.resourcesPath = nativeDirectory;
  });

  afterAll(async () => {
    if (previousResources === undefined) delete host.resourcesPath;
    else host.resourcesPath = previousResources;
    if (nativeDirectory) await rm(nativeDirectory, { recursive: true, force: true });
  });

  if (enabled) {
    mock.module('@/client/lilka/electron/history-status-outbox', () => ({
      HistoryStatusOutbox: class {
        async stage() {}
        async drain() {}
        async expire() {}
      },
    }));
    mock.module('@/client/lilka/electron/history-mac-document', () => ({ historyMacDocumentPath: () => readDocumentPath() }));
    mock.module('@/client/lilka/electron/history-mac-browser-context', () => ({ historyMacBrowserOrigin: () => readBrowserOrigin() }));
    mock.module('@/server/shared/accessibility/mac-accessibility.provider', () => ({
      MacAccessibilityProvider: class {
        async getTree() {
          return { ok: false, source: 'ax', app: 'fixture', error: 'Synthetic fixture has no accessibility tree', coverageIncomplete };
        }
      },
      parseAxLines: () => {
        throw new Error('Native accessibility parsing is outside this observer fixture');
      },
    }));
    mock.module('@/client/lilka/electron/history-mac-context', () => ({
      historyMacContext: async () => ({ appId: 'fixture', pid: 1, windowId: 1 }),
      isLilkaCaptureContext: () => false,
    }));
    mock.module('electron', () => ({
      desktopCapturer: { getSources },
      powerMonitor: { on: powerOn, removeListener: powerRemove, getSystemIdleTime: () => idle, getSystemIdleState: () => 'active' },
      systemPreferences: { getMediaAccessStatus: () => 'granted' },
    }));
  }

  (enabled ? it : it.skip)('stages state transitions once and retries diagnostics without recapturing or losing their identity', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    const config = { principalId: randomUUID(), deviceId: randomUUID(), version: 1, policy: HistoryPolicySchema.parse({ enabled: true }) };
    let pending: any;
    let fail = true;
    const stage = mock(async (_owner: string, event: unknown) => {
      pending = event;
    });
    const outbox = {
      stage,
      expire: async () => {},
      drain: async (_owner: string, _device: string, _version: number, deliver: (event: any) => Promise<unknown>) => {
        if (pending && (await deliver(pending))) pending = undefined;
      },
    };
    const observer = new HistoryObserver(
      'http://localhost:3999',
      'test',
      '/tmp',
      {
        expireOffline: async () => 0,
        saveRetentionPolicy: async () => {},
        expire: async () => 0,
        recover: async () => [],
      } as any,
      outbox as any,
    ) as any;
    observer.request = async (path: string, event: any) => {
      if (path === 'configuration') return { ok: true, json: async () => config };
      expect(path).toBe('status');
      return { ok: !fail, json: async () => ({ id: event.id }) };
    };
    try {
      await observer.sample();
      expect(stage).toHaveBeenCalledTimes(1);
      expect(pending.state).toBe('paused');
      expect(observer.status().statusDeliveryError).toBe(true);
      const originalId = pending.id;
      fail = false;
      await observer.sample();
      expect(stage).toHaveBeenCalledTimes(1);
      expect(stage.mock.calls[0]![1]).toMatchObject({ id: originalId });
      expect(pending).toBeUndefined();
      expect(observer.status().statusDeliveryError).toBe(false);
    } finally {
      observer.stop();
    }
  });

  (enabled ? it : it.skip)('drains previously saved diagnostics even when staging fails at capacity', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    let full = true;
    const attemptedIds: string[] = [];
    const stage = mock(async (_owner: string, event: { id: string }) => {
      attemptedIds.push(event.id);
      if (full) throw new Error('Status outbox capacity exceeded');
    });
    const drain = mock(async () => {
      full = false;
    });
    const config = { principalId: randomUUID(), deviceId: randomUUID(), version: 1, policy: HistoryPolicySchema.parse({ enabled: true }) };
    const observer = new HistoryObserver(
      'http://localhost:3999',
      'test',
      '/tmp',
      {
        expireOffline: async () => 0,
        saveRetentionPolicy: async () => {},
        expire: async () => 0,
        recover: async () => [],
      } as any,
      { stage, drain, expire: async () => {} } as any,
    ) as any;
    observer.request = async () => ({ ok: true, json: async () => config });
    try {
      await observer.sample();
      expect(drain).toHaveBeenCalledTimes(1);
      expect(observer.status().statusDeliveryError).toBe(true);
      await observer.sample();
      expect(stage).toHaveBeenCalledTimes(2);
      expect(attemptedIds[1]).toBe(attemptedIds[0]);
      expect(observer.status().statusDeliveryError).toBe(false);
    } finally {
      observer.stop();
    }
  });

  (enabled ? it : it.skip)('registers one polling timer and one set of power listeners and cannot restart a disposed observer', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    const observer = new HistoryObserver('http://localhost:3999', 'test', '/tmp', {} as any) as any;
    powerOn.mockClear();
    powerRemove.mockClear();
    observer.start();
    const timer = observer.timer;
    try {
      observer.start();
      expect(observer.timer).toBe(timer);
      expect(powerOn).toHaveBeenCalledTimes(4);
      observer.stop();
      observer.stop();
      expect(powerRemove).toHaveBeenCalledTimes(4);
      observer.start();
      observer.selectSurface('window:1');
      expect(powerOn).toHaveBeenCalledTimes(4);
      expect(observer.status().state).toBe('paused');
      expect(observer.status().surfaceId).toBeNull();
    } finally {
      clearInterval(timer);
      observer.stop();
    }
  });

  (enabled && process.platform === 'darwin' ? it : it.skip)('discards screenshots when native accessibility reports an interrupted scan', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    const stage = mock(async () => {});
    const toPNG = mock(() => Buffer.from('synthetic'));
    const observer = new HistoryObserver('http://localhost:3999', 'test', '/tmp', {
      expireOffline: async () => 0,
      saveRetentionPolicy: async () => {},
      expire: async () => 0,
      recover: async () => [],
      stage,
    } as any) as any;
    observer.request = async () => ({
      ok: true,
      json: async () => ({ principalId: randomUUID(), deviceId: randomUUID(), version: 1, policy: HistoryPolicySchema.parse({ enabled: true }) }),
    });
    getSources.mockImplementationOnce(async () => [{ id: 'window:1', name: 'Fixture', thumbnail: { isEmpty: () => false, toPNG } }] as any);
    coverageIncomplete = true;
    try {
      observer.selectSurface('window:1');
      await observer.sample();
      expect(observer.status().state).toBe('unavailable');
      expect(stage).not.toHaveBeenCalled();
      expect(toPNG).not.toHaveBeenCalled();
    } finally {
      observer.stop();
      coverageIncomplete = false;
      getSources.mockClear();
    }
  });

  (enabled ? it : it.skip)('does not start delivery if the session locks during pending recovery', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    let observer: any;
    observer = new HistoryObserver('http://localhost:3999', 'test', '/tmp', {
      expireOffline: async () => 0,
      saveRetentionPolicy: async () => {},
      expire: async () => 0,
      recover: async () => {
        observer.lock();
        return [{ sessionId: randomUUID(), sequence: 0 }];
      },
    } as any);
    const request = mock(async (path: string) => {
      if (path !== 'configuration') throw new Error('Delivery must not start');
      return { ok: true, json: async () => ({ principalId: randomUUID(), deviceId: randomUUID(), version: 1, policy: { enabled: true } }) };
    });
    observer.request = request;
    try {
      await observer.sample();
      expect(request).toHaveBeenCalledTimes(1);
      expect(observer.status().state).toBe('paused');
      expect(observer.status().pendingEvents).toBe(0);
    } finally {
      observer.stop();
    }
  });

  (enabled ? it : it.skip)('discards a native capture result completed after observer shutdown', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    const stage = mock(async () => {});
    const observer = new HistoryObserver('http://localhost:3999', 'test', '/tmp', {
      expireOffline: async () => 0,
      saveRetentionPolicy: async () => {},
      expire: async () => 0,
      recover: async () => [],
      stage,
    } as any) as any;
    observer.request = async () => ({
      ok: true,
      json: async () => ({
        principalId: randomUUID(),
        deviceId: randomUUID(),
        version: 1,
        policy: { enabled: true, sampleSeconds: 15, idleSeconds: 300, excludedApps: [], excludedDomains: [] },
      }),
    });
    let entered!: () => void;
    const started = new Promise<void>((resolveWait) => {
      entered = resolveWait;
    });
    let release!: () => void;
    const pending = new Promise<never[]>((resolveWait) => {
      release = () => resolveWait([]);
    });
    getSources.mockImplementationOnce(async () => {
      entered();
      return pending;
    });
    observer.selectSurface('window:1');
    const sampling = observer.sample();
    try {
      await started;
      observer.stop();
      release();
      await sampling;
      expect(observer.status().state).toBe('paused');
      expect(observer.status().pendingEvents).toBe(0);
      expect(stage).not.toHaveBeenCalled();
    } finally {
      release();
      await sampling;
      observer.stop();
      getSources.mockClear();
    }
  });

  (enabled ? it : it.skip)('applies configured sample and idle intervals and does not collect without a selected surface', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    const observer = new HistoryObserver('http://localhost:3999', 'test', '/tmp', {
      expireOffline: async () => 0,
      saveRetentionPolicy: async () => {},
      expire: async () => 0,
      recover: async () => [],
      stage: async () => {},
      acknowledge: async () => {},
    } as any) as any;
    const config = {
      principalId: randomUUID(),
      deviceId: randomUUID(),
      version: 1,
      policy: { enabled: true, sampleSeconds: 60, idleSeconds: 300, excludedApps: [], excludedDomains: [] },
    };
    observer.request = async () => ({ ok: true, json: async () => config });
    await observer.sample();
    expect(getSources).not.toHaveBeenCalled();
    observer.selectSurface('window:1');
    await observer.sample();
    await observer.sample();
    expect(getSources).toHaveBeenCalledTimes(1);
    observer.lastSampleAt -= 61_000;
    await observer.sample();
    expect(getSources).toHaveBeenCalledTimes(2);
    observer.lastSampleAt -= 61_000;
    idle = 300;
    await observer.sample();
    expect(getSources).toHaveBeenCalledTimes(2);
    expect(observer.status().state).toBe('paused');
    idle = 0;
    observer.lock();
    await observer.sample();
    expect(getSources).toHaveBeenCalledTimes(2);
    observer.stop();
  });

  (enabled && process.platform === 'darwin' ? it : it.skip)(
    'applies native domain exclusions before requesting screenshots and fails closed on missing identity',
    async () => {
      const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
      const stage = mock(async () => {});
      const observer = new HistoryObserver('http://localhost:3999', 'test', '/tmp', {
        expireOffline: async () => 0,
        saveRetentionPolicy: async () => {},
        expire: async () => 0,
        recover: async () => [],
        stage,
      } as any) as any;
      const config = {
        principalId: randomUUID(),
        deviceId: randomUUID(),
        version: 1,
        policy: { enabled: true, sampleSeconds: 15, idleSeconds: 300, excludedApps: [], excludedDomains: ['example.com'] },
      };
      observer.request = async () => ({ ok: true, json: async () => config });
      getSources.mockClear();
      try {
        for (const origin of ['https://example.com', 'https://private.example.com', null]) {
          browserOrigin = origin;
          observer.selectSurface('window:1');
          await observer.sample();
          expect(getSources).not.toHaveBeenCalled();
          expect(observer.status().state).toBe(origin ? 'paused' : 'unavailable');
        }
        browserOrigin = 'https://example.org';
        observer.selectSurface('window:1');
        await observer.sample();
        expect(getSources).toHaveBeenCalledTimes(1);
        expect(stage).not.toHaveBeenCalled(); // Fixture supplies no actual screen.
      } finally {
        browserOrigin = null;
        observer.stop();
        getSources.mockClear();
      }
    },
  );

  (enabled && process.platform === 'darwin' ? it : it.skip)(
    'discards navigation or identity loss during capture and persists a stable authorized origin',
    async () => {
      const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
      for (const destination of ['https://excluded.example', null, 'https://allowed.example']) {
        let reads = 0;
        readBrowserOrigin = async () => (++reads === 1 ? 'https://allowed.example' : destination);
        const stage = mock(async (_principal: string, _event: unknown) => {});
        const observer = new HistoryObserver('http://localhost:3999', 'test', '/tmp', {
          expireOffline: async () => 0,
          saveRetentionPolicy: async () => {},
          expire: async () => 0,
          recover: async () => [],
          stage,
        } as any) as any;
        const config = {
          principalId: randomUUID(),
          deviceId: randomUUID(),
          version: 1,
          policy: HistoryPolicySchema.parse({ enabled: true, excludedDomains: ['excluded.example'] }),
        };
        observer.request = async () => ({ ok: true, json: async () => config });
        getSources.mockImplementationOnce(
          async () =>
            [{ id: 'window:1', name: 'Synthetic capture', thumbnail: { isEmpty: () => false, toPNG: () => Buffer.from('synthetic-image-only') } }] as any,
        );
        try {
          observer.selectSurface('window:1');
          await observer.sample();
          expect(reads).toBe(2);
          if (destination === 'https://allowed.example') {
            expect(stage).toHaveBeenCalledTimes(1);
            const [principal, event] = stage.mock.calls[0]!;
            expect(principal).toBe(config.principalId);
            expect(event).toMatchObject({ url: destination, accessibilityAvailable: false, text: '' });
            expect(observer.status().state).toBe('capturing');
          } else {
            expect(stage).not.toHaveBeenCalled();
            expect(observer.status().state).toBe('paused');
            expect(observer.status().pendingEvents).toBe(0);
          }
        } finally {
          observer.stop();
          readBrowserOrigin = async () => browserOrigin;
          getSources.mockClear();
        }
      }
    },
  );

  (enabled && process.platform === 'darwin' ? it : it.skip)('discards changed or lost document identity and persists a stable native path', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    for (const destination of ['/synthetic/other.txt', null, '/synthetic/document.txt']) {
      let reads = 0;
      readDocumentPath = async () => (++reads === 1 ? '/synthetic/document.txt' : destination);
      const stage = mock(async (_principal: string, _event: unknown) => {});
      const observer = new HistoryObserver('http://localhost:3999', 'test', '/tmp', {
        expireOffline: async () => 0,
        saveRetentionPolicy: async () => {},
        expire: async () => 0,
        recover: async () => [],
        stage,
      } as any) as any;
      observer.request = async () => ({
        ok: true,
        json: async () => ({ principalId: randomUUID(), deviceId: randomUUID(), version: 1, policy: HistoryPolicySchema.parse({ enabled: true }) }),
      });
      getSources.mockImplementationOnce(
        async () =>
          [{ id: 'window:1', name: 'Synthetic document', thumbnail: { isEmpty: () => false, toPNG: () => Buffer.from('synthetic-image-only') } }] as any,
      );
      try {
        observer.selectSurface('window:1');
        await observer.sample();
        expect(reads).toBe(2);
        if (destination === '/synthetic/document.txt') {
          expect(stage).toHaveBeenCalledTimes(1);
          expect(stage.mock.calls[0]![1]).toMatchObject({ canonicalPath: destination });
        } else {
          expect(stage).not.toHaveBeenCalled();
          expect(observer.status().state).toBe('paused');
          expect(observer.status().pendingEvents).toBe(0);
        }
      } finally {
        observer.stop();
        readDocumentPath = async () => null;
        getSources.mockClear();
      }
    }
  });

  (enabled ? it : it.skip)('recovers durable pending data without a selected surface and preserves revoked generations', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    const { HistoryDesktopSpool } = await import('@/client/lilka/electron/history-desktop-spool');
    const directory = await mkdtemp(join(tmpdir(), 'lilka-observer-recovery-'));
    try {
      idle = 0;
      getSources.mockClear();
      const config = {
        principalId: randomUUID(),
        deviceId: randomUUID(),
        version: 1,
        policy: { enabled: true, screenshotDays: 7, textDays: 30, sampleSeconds: 60, segmentSeconds: 300, idleSeconds: 300, excludedApps: [] },
      };
      const event = {
        deviceId: config.deviceId,
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date().toISOString(),
        localDate: '2026-09-07',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Recovered evidence',
        accessibilityAvailable: true,
      };
      const spool = new HistoryDesktopSpool(directory);
      await spool.stage(config.principalId, event);
      let sends = 0;
      let storageFull = true;
      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(request) {
          expect(request.headers.get('x-lilka-history-token')).toBe('test');
          const path = new URL(request.url).pathname;
          if (path === '/history-capture/configuration') return Response.json(config);
          expect(path).toBe('/history-capture/segments');
          expect((await request.json()).events).toEqual([event]);
          sends++;
          if (storageFull) return Response.json({ error: 'storage capacity' }, { status: 507 });
          return Response.json({ segmentId: historySegmentIdentity(config.principalId, [event]).segmentId, sourceIds: [randomUUID()] });
        },
      });
      const observer = new HistoryObserver(`http://127.0.0.1:${server.port}`, 'test', directory, spool) as any;
      try {
        config.policy.enabled = false;
        await observer.sample();
        expect(sends).toBe(0);
        expect(observer.status().state).toBe('disabled');
        observer.selectSurface('window:1');
        expect(observer.status().state).toBe('disabled');
        observer.selectSurface(null);
        expect(observer.status().state).toBe('disabled');
        expect(await spool.recover(config.principalId, config.deviceId, 1)).toEqual([event]);
        config.policy.enabled = true;
        observer.lock();
        await observer.sample();
        expect(sends).toBe(0);
        observer.unlock();
        await observer.sample();
        expect(sends).toBe(1);
        expect(getSources).not.toHaveBeenCalled();
        expect(observer.status().state).toBe('error');
        expect(await new HistoryDesktopSpool(directory).recover(config.principalId, config.deviceId, 1)).toEqual([event]);
        storageFull = false;
        await observer.sample();
        expect(sends).toBe(2);
        expect(getSources).not.toHaveBeenCalled();
        expect(await new HistoryDesktopSpool(directory).recover(config.principalId, config.deviceId, 1)).toEqual([]);
        await spool.stage(config.principalId, { ...event, sequence: 1 });
        config.version = 2;
        await observer.sample();
        expect(sends).toBe(2);
        expect(await new HistoryDesktopSpool(directory).recover(config.principalId, config.deviceId, 1)).toEqual([{ ...event, sequence: 1 }]);
        const originalPrincipal = config.principalId;
        config.principalId = randomUUID();
        await observer.sample();
        await observer.sample();
        expect(sends).toBe(2);
        expect(getSources).not.toHaveBeenCalled();
        expect(await spool.recover(originalPrincipal, config.deviceId, 1)).toEqual([{ ...event, sequence: 1 }]);
      } finally {
        observer.stop();
        await server.stop(true);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  (enabled ? it : it.skip)('flushes due segments during inactivity and retries the same batch without recapturing', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    getSources.mockClear();
    idle = 300;
    const observer = new HistoryObserver('http://localhost:3999', 'test', '/tmp', {
      expireOffline: async () => 0,
      saveRetentionPolicy: async () => {},
      expire: async () => 0,
      recover: async () => [],
      stage: async () => {},
      acknowledge: async () => {},
    } as any) as any;
    const config = {
      principalId: randomUUID(),
      deviceId: randomUUID(),
      version: 1,
      policy: { enabled: true, sampleSeconds: 60, segmentSeconds: 300, idleSeconds: 300, excludedApps: [] },
    };
    const event = {
      deviceId: config.deviceId,
      policyVersion: 1,
      sessionId: randomUUID(),
      sequence: 0,
      observedAt: new Date().toISOString(),
      localDate: '2026-09-07',
      appId: 'fixture',
      title: 'Synthetic',
      text: 'Buffered evidence',
      accessibilityAvailable: true,
    };
    observer.segment.authorize(config.principalId, config.deviceId, config.version);
    observer.recoveredAuthority = JSON.stringify([config.principalId, config.deviceId, config.version]);
    observer.segment.append(event, performance.now() - 301000, 300);
    const sent: string[] = [];
    let accept = false;
    let receiptId = 'a'.repeat(64);
    observer.request = async (path: string, body?: unknown) => {
      if (path === 'configuration') return { ok: true, json: async () => config };
      expect(path).toBe('segments');
      sent.push(JSON.stringify(body));
      return { ok: accept, json: async () => ({ segmentId: receiptId, sourceIds: [randomUUID()] }) };
    };
    await observer.sample();
    expect(observer.status().pendingEvents).toBe(1);
    expect(observer.status().state).toBe('error');
    accept = true;
    await observer.sample();
    expect(observer.status().pendingEvents).toBe(1);
    receiptId = historySegmentIdentity(config.principalId, [event]).segmentId;
    await observer.sample();
    expect(sent).toHaveLength(3);
    expect(new Set(sent).size).toBe(1);
    expect(observer.status().pendingEvents).toBe(0);
    expect(observer.status().state).toBe('paused');
    expect(getSources).not.toHaveBeenCalled();
    observer.stop();
    idle = 0;
  });

  (enabled ? it : it.skip)('reconciles expired-image receipts before delivering text-only pending events over HTTP', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    const { HistoryDesktopSpool } = await import('@/client/lilka/electron/history-desktop-spool');
    const { CapturedHistorySchema } = await import('@/server/shared/schemas/history-capture.schema');
    const { createHash } = await import('node:crypto');
    for (const alreadyReceived of [true, false]) {
      const directory = await mkdtemp(join(tmpdir(), 'lilka-expired-delivery-'));
      const config = {
        principalId: randomUUID(),
        deviceId: randomUUID(),
        version: 1,
        policy: { enabled: true, screenshotDays: 7, textDays: 30, segmentSeconds: 300, idleSeconds: 300 },
      };
      const event = CapturedHistorySchema.parse({
        deviceId: config.deviceId,
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date(Date.now() - 8 * 86_400_000).toISOString(),
        localDate: '2026-09-07',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Evidence',
        accessibilityAvailable: true,
        screenshot: { mimeType: 'image/png', data: 'iVBORw0KGgo=' },
      });
      const { screenshot: _screenshot, ...text } = event;
      let queries = 0;
      let sends = 0;
      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(request) {
          const path = new URL(request.url).pathname;
          if (path.endsWith('/configuration')) return Response.json(config);
          const body = await request.json();
          if (path.endsWith('/receipts')) {
            queries++;
            expect(body.hashes).toEqual([event, text].map((value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')));
            return Response.json({ received: alreadyReceived, conflict: false });
          }
          expect(path).toBe('/history-capture/segments');
          expect(body.events).toEqual([text]);
          sends++;
          return Response.json({ segmentId: historySegmentIdentity(config.principalId, body.events).segmentId, sourceIds: [randomUUID()] });
        },
      });
      const spool = new HistoryDesktopSpool(directory);
      const observer = new HistoryObserver(`http://127.0.0.1:${server.port}`, 'test', directory, spool) as any;
      try {
        getSources.mockClear();
        idle = 0;
        await spool.stage(config.principalId, event);
        await observer.sample();
        expect(queries).toBe(1);
        expect(sends).toBe(alreadyReceived ? 0 : 1);
        expect(getSources).not.toHaveBeenCalled();
        expect(await spool.recover(config.principalId, config.deviceId, 1)).toEqual([]);
      } finally {
        observer.stop();
        await server.stop(true);
        await rm(directory, { recursive: true, force: true });
      }
    }
  });

  (enabled ? it : it.skip)('performs cold-start retention while locked without contacting the server or collecting a screen', async () => {
    const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
    const { HistoryDesktopSpool } = await import('@/client/lilka/electron/history-desktop-spool');
    const directory = await mkdtemp(join(tmpdir(), 'lilka-locked-retention-'));
    const principal = randomUUID();
    const deviceId = randomUUID();
    const spool = new HistoryDesktopSpool(directory);
    const observer = new HistoryObserver('http://127.0.0.1:1', 'test', directory, spool) as any;
    try {
      await spool.stage(principal, {
        deviceId,
        policyVersion: 1,
        sessionId: randomUUID(),
        sequence: 0,
        observedAt: new Date(Date.now() - 31 * 86_400_000).toISOString(),
        localDate: '2026-09-07',
        appId: 'fixture',
        title: 'Synthetic',
        text: 'Expired',
        accessibilityAvailable: true,
      });
      await spool.saveRetentionPolicy(principal, { screenshotDays: 7, textDays: 30 });
      let requests = 0;
      observer.request = async () => {
        requests++;
        throw new Error('Server unavailable');
      };
      getSources.mockClear();
      observer.lock();
      await observer.sample();
      expect(requests).toBe(0);
      expect(getSources).not.toHaveBeenCalled();
      expect(await new HistoryDesktopSpool(directory).recover(principal, deviceId, 1)).toEqual([]);
    } finally {
      observer.stop();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
