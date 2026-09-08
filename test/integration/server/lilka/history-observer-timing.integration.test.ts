import { afterAll, beforeAll, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { historySegmentIdentity } from '@/server/shared/helpers/history-segment-identity';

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
if (enabled)
  mock.module('@/client/lilka/electron/history-status-outbox', () => ({
    HistoryStatusOutbox: class {
      async stage() {}
      async drain() {}
      async expire() {}
    },
  }));
if (enabled) mock.module('@/client/lilka/electron/history-mac-document', () => ({ historyMacDocumentPath: () => readDocumentPath() }));
if (enabled) mock.module('@/client/lilka/electron/history-mac-browser-context', () => ({ historyMacBrowserOrigin: () => readBrowserOrigin() }));
if (enabled)
  mock.module('@/server/lilka/tools/outbound/tools/system/computer-use/perception/mac-accessibility.provider', () => ({
    MacAccessibilityProvider: class {
      async getTree() {
        return { ok: false, source: 'ax', app: 'fixture', error: 'Synthetic fixture has no accessibility tree', coverageIncomplete };
      }
    },
    parseAxLines: () => {
      throw new Error('Native accessibility parsing is outside this observer fixture');
    },
  }));

(enabled ? it : it.skip)('stages state transitions once and retries diagnostics without recapturing or losing their identity', async () => {
  const { HistoryObserver } = await import('@/client/lilka/electron/history-observer');
  const config = { principalId: randomUUID(), deviceId: randomUUID(), version: 1, policy: HistoryPolicySchema.parse({ enabled: true }) };
  let pending: any,
    fail = true;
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
if (enabled)
  mock.module('@/client/lilka/electron/history-mac-context', () => ({
    historyMacContext: async () => ({ appId: 'fixture', pid: 1, windowId: 1 }),
    isLilkaCaptureContext: () => false,
  }));
if (enabled)
  mock.module('electron', () => ({
    desktopCapturer: { getSources },
    powerMonitor: { on: powerOn, removeListener: powerRemove, getSystemIdleTime: () => idle, getSystemIdleState: () => 'active' },
    systemPreferences: { getMediaAccessStatus: () => 'granted' },
  }));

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
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let release!: () => void;
  const pending = new Promise<never[]>((resolve) => {
    release = () => resolve([]);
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
    const { screenshot, ...text } = event;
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
