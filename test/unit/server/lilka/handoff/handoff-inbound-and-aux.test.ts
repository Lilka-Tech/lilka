import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import WebSocket from 'ws';
import { HandoffConfigService } from '@/server/lilka/handoff/application/services/handoff-config.service';
import { HandoffMicroBatchExecutorService } from '@/server/lilka/handoff/application/services/handoff-micro-batch-executor.service';
import { HandoffPlaybookService } from '@/server/lilka/handoff/application/services/handoff-playbook.service';
import { HandoffSafetyService } from '@/server/lilka/handoff/application/services/handoff-safety.service';
import { HandoffSessionService } from '@/server/lilka/handoff/application/services/handoff-session.service';
import { HandoffSessionBusService } from '@/server/lilka/handoff/application/services/handoff-session-bus.service';
import type { DesktopControlPort } from '@/server/lilka/handoff/domain/contracts/desktop-control.port';
import type { HandoffModelResolverPort } from '@/server/lilka/handoff/domain/contracts/handoff-cognition.port';
import { HandoffPlaybookEntity } from '@/server/lilka/handoff/domain/entities/handoff-playbook.entity';
import { HandoffSessionEntity } from '@/server/lilka/handoff/domain/entities/handoff-session.entity';
import { HandoffRepository } from '@/server/lilka/handoff/domain/repositories/handoff.repository';
import { HandoffWsController } from '@/server/lilka/handoff/inbound/controllers/handoff-ws.controller';
import { HandoffRouter } from '@/server/lilka/handoff/inbound/routers/handoff.router';
import { CanonicalComposableBrainAdapter } from '@/server/lilka/handoff/outbound/adapters/canonical-composable-brain.adapter';
import { HandoffTtsAdapter } from '@/server/lilka/handoff/outbound/adapters/handoff-tts.adapter';
import { LiveStreamBrainAdapter } from '@/server/lilka/handoff/outbound/adapters/live-stream-brain.adapter';
import { WorkBrowserShortcutAdapter } from '@/server/lilka/handoff/outbound/adapters/work-browser-shortcut.adapter';

function createStubDesktop(): DesktopControlPort {
  return {
    listApps: async () => [{ name: 'Finder', bundleId: 'com.apple.finder', pid: 10 }],
    listWindows: async () => [],
    query: async () => [],
    getAppState: async () => ({ elements: [], rawText: '' }),
    click: async () => ({ ok: true }),
    performSecondaryAction: async () => ({ ok: true }),
    scroll: async () => ({ ok: true }),
    drag: async () => ({ ok: true }),
    typeText: async () => ({ ok: true }),
    pressKey: async () => ({ ok: true }),
    setValue: async () => ({ ok: true }),
    selectText: async () => ({ ok: true }),
    getManagedServerPid: () => 9999,
    probeHealth: async () => ({ ok: true, mode: 'managed_stdio', pid: 9999, appCount: 1, tools: ['list_apps'] }),
    dispose: async () => {},
  };
}

describe('Handoff inbound controllers, router, TTS, and Work Browser shortcut', () => {
  let dataSource: DataSource;
  let repository: HandoffRepository;
  let configService: HandoffConfigService;
  let playbookService: HandoffPlaybookService;
  let sessionService: HandoffSessionService;

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [HandoffSessionEntity, HandoffPlaybookEntity],
      synchronize: true,
    });
    await dataSource.initialize();
    repository = new HandoffRepository(dataSource.getRepository(HandoffSessionEntity), dataSource.getRepository(HandoffPlaybookEntity));
    configService = new HandoffConfigService();
    playbookService = new HandoffPlaybookService(repository);
    const safety = new HandoffSafetyService();
    const resolver: HandoffModelResolverPort = {
      resolveGlobalTextClient: async () => null,
      resolveGlobalTextClientByRef: async () => null,
      resolveGlobalDecisionsClient: async () => ({
        predicate: async () => ({ value: false, probability: 0.1 }),
        choice: async () => ({ selectedId: 'done', abstained: false, confidence: 0.9 }) as any,
        score: async () => ({ expected: 0, probabilities: {} }),
      }),
    };
    sessionService = new HandoffSessionService(
      configService,
      repository,
      new HandoffSessionBusService(),
      safety,
      playbookService,
      new HandoffMicroBatchExecutorService(safety),
      createStubDesktop(),
      new CanonicalComposableBrainAdapter(),
      new LiveStreamBrainAdapter(),
      new HandoffTtsAdapter(),
      undefined,
      resolver,
    );
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('HandoffRouter exposes all 12 procedures cleanly', async () => {
    const router = new HandoffRouter(configService, repository, playbookService, sessionService);
    const cfg = await router.getConfig();
    expect(cfg.enabled).toBe(true);

    const updated = await router.updateConfig({ outputMode: 'silent' });
    expect(updated.outputMode).toBe('silent');

    const topology = await router.previewTopology();
    expect(topology.topologyId).toBe('decisions_only');

    const probe = await router.probeDesktopControl();
    expect(probe.ok).toBe(true);

    const started = await router.startSession({ outputMode: 'text', title: 'Router Smoke' });
    expect(started.sessionId).toBeTruthy();

    const stopped = await router.stopSession();
    expect(stopped.stopped).toBe(true);

    const sessions = await router.listSessions({ limit: 10 });
    expect(sessions.length).toBeGreaterThanOrEqual(1);
    const fetched = await router.getSession({ id: started.sessionId });
    expect(fetched?.title).toBe('Router Smoke');
    expect((await router.deleteSession({ id: started.sessionId })).deleted).toBe(true);

    const pb = await router.upsertPlaybook({
      bundleId: 'com.apple.Preview',
      appName: 'Preview',
      intentTitle: 'Zoom fit',
      keywords: ['zoom', 'fit'],
      steps: [{ kind: 'press_key', key: '9', modifiers: ['command'] }],
    });
    expect((await router.listPlaybooks({ bundleId: 'com.apple.Preview' })).length).toBe(1);
    expect((await router.deletePlaybook({ id: pb.id })).deleted).toBe(true);
  });

  it('HandoffWsController enforces loopback + ephemeral token and dispatches WS lifecycle messages', async () => {
    const httpServer = createServer((_req, res) => {
      res.statusCode = 404;
      res.end();
    });
    const routes = new Map<string, (req: any, reply: any) => Promise<any>>();
    const fakeFastify = {
      server: httpServer,
      get: (path: string, handler: (req: any, reply: any) => Promise<any>) => routes.set(path, handler),
    };
    const fakeHost = { httpAdapter: { getInstance: () => fakeFastify } } as any;

    const controller = new HandoffWsController(fakeHost, sessionService);
    controller.onModuleInit();

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const address = httpServer.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    // Bootstrap HTTP route rejects non-loopback host and returns token on loopback
    const bootstrapHandler = routes.get('/api/handoff/bootstrap')!;
    let statusCode = 0;
    let body: any = null;
    const reply = {
      status(code: number) {
        statusCode = code;
        return { send: (payload: any) => (body = payload) };
      },
    };
    await bootstrapHandler({ headers: { host: 'evil.example.com' }, socket: { remoteAddress: '127.0.0.1' } }, reply);
    expect(statusCode).toBe(403);

    await bootstrapHandler({ headers: { host: `127.0.0.1:${port}` }, socket: { remoteAddress: '127.0.0.1' } }, reply);
    expect(statusCode).toBe(200);
    expect(body.token).toBe(controller.getEphemeralToken());

    // WS rejects bad token
    await expect(
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/handoff?token=wrong`);
        ws.on('open', () => {
          ws.close();
          resolve();
        });
        ws.on('error', (err) => reject(err));
      }),
    ).rejects.toThrow();

    // WS connects with valid token, starts + interrupts + stops session
    const received: any[] = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/handoff?token=${controller.getEphemeralToken()}`);
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8'));
        received.push(msg);
        if (msg.type === 'connected') {
          ws.send(JSON.stringify({ type: 'session.start', outputMode: 'text' }));
        } else if (msg.type === 'session.state' && msg.status === 'ready') {
          ws.send(JSON.stringify({ type: 'human.interrupt', source: 'escape' }));
        } else if (msg.type === 'session.state' && msg.status === 'paused') {
          ws.send(JSON.stringify({ type: 'session.stop' }));
        } else if (msg.type === 'session.state' && msg.status === 'completed') {
          ws.close();
          resolve();
        }
      });
      ws.on('error', reject);
    });

    expect(received.some((m) => m.type === 'session.state' && m.status === 'paused')).toBe(true);
    expect(received.some((m) => m.type === 'session.state' && m.status === 'completed')).toBe(true);

    await controller.onModuleDestroy();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  it('HandoffTtsAdapter synthesizes via audio client, supports immediate abort, and falls back to local speech', async () => {
    const tts = new HandoffTtsAdapter();

    // Zero-config local fallback
    const local = await tts.synthesize('First sentence. Second sentence. Third sentence should be trimmed.');
    expect(local.audioBase64).toBeNull();
    expect(local.speakLocallyText).toBe('First sentence. Second sentence.');

    // Aborted before start
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    const aborted = await tts.synthesize('Hello', { signal: abortCtrl.signal });
    expect(aborted.aborted).toBe(true);

    // Client audio file read + cleanup
    const dir = await mkdtemp(join(tmpdir(), 'lilka-handoff-tts-'));
    const audioPath = join(dir, 'reply.mp3');
    await writeFile(audioPath, Buffer.from('ID3_FAKE_MP3'));
    try {
      const audioRes = await tts.synthesize('Clicked Save.', {
        audioClient: {
          id: 'openai/tts-1',
          provider: 'openai',
          generateSpeech: async () => ({
            audio: { path: audioPath, relativePath: 'reply.mp3', fileName: 'reply.mp3', mimeType: 'audio/mpeg', bytes: 12 },
            format: 'mp3',
            model: 'tts-1',
            provider: 'openai',
          }),
          generateAudio: async () => {
            throw new Error('unused');
          },
        },
      });
      expect(audioRes.audioBase64).toBe(Buffer.from('ID3_FAKE_MP3').toString('base64'));
      expect(audioRes.mimeType).toBe('audio/mpeg');
      expect(audioRes.speakLocallyText).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('WorkBrowserShortcutAdapter detects Lilka app and skips non-Lilka apps cleanly', async () => {
    const adapter = new WorkBrowserShortcutAdapter();
    expect(adapter.isLilkaWorkBrowserActive({ bundleId: 'com.lilka.desktop', appName: 'Lilka', pid: 1 })).toBe(true);
    expect(adapter.isLilkaWorkBrowserActive({ bundleId: 'com.apple.Safari', appName: 'Safari', pid: 2 })).toBe(false);

    const skipped = await adapter.tryDispatch({ kind: 'click', elementId: 'el_1' }, { activeApp: { bundleId: 'com.apple.Safari', appName: 'Safari', pid: 2 } });
    expect(skipped.handled).toBe(false);
  });
});
