import { afterEach, describe, expect, it, mock } from 'bun:test';
import { EventEmitter } from 'node:events';
import type { FloatingBarMode } from '@/client/lilka/electron/ambient/floating-bar';
import {
  HandoffDesktopController,
  type HandoffDrawingOverlayPort,
  type HandoffFloatingBarPort,
  type HandoffLocalSpeechProcess,
  type HandoffNativeAddon,
  type HandoffWebSocketLike,
} from '@/client/lilka/electron/ambient/handoff-controller';
import { type AmbientCaptureConfig, DEFAULT_AMBIENT_CAPTURE_CONFIG } from '@/shared/models/ambient-capture.schema';
import type { HandoffOverlayTelemetry, HandoffTopologySummary } from '@/shared/models/handoff.schema';

const SAMPLE_TOPOLOGY: HandoffTopologySummary = {
  topologyId: 'decisions_llm',
  ready: true,
  label: 'Jev + LLM',
  description: 'Dual process',
  activePieces: ['decisions', 'llm'],
  primaryRole: 'decisions',
  supportsFreeTextGeneration: true,
  supportsVisualGrounding: false,
  supportsLiveStreaming: false,
  supportsVoiceInput: true,
  supportsVoiceOutput: false,
  warnings: [],
};

class FakeWebSocket extends EventEmitter implements HandoffWebSocketLike {
  readyState = 0;
  readonly sent: Array<Record<string, unknown>> = [];
  closed = false;

  constructor(
    public readonly url: string,
    public readonly options: { headers: Record<string, string> },
  ) {
    super();
    queueMicrotask(() => {
      if (this.closed) return;
      this.readyState = 1;
      this.emit('open');
    });
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
    this.emit('close');
  }

  emitServerEvent(payload: Record<string, unknown>): void {
    this.emit('message', JSON.stringify(payload));
  }
}

class FakeSpeechProcess extends EventEmitter implements HandoffLocalSpeechProcess {
  killed = false;
  kill(): boolean {
    this.killed = true;
    this.emit('exit');
    return true;
  }
}

function createHarness(overrides?: { config?: Partial<AmbientCaptureConfig['handoff']>; processPid?: number }) {
  const humanQueue: Array<Record<string, unknown>> = [];
  const vadQueue: Array<Record<string, unknown>> = [];
  let sceneState: Record<string, unknown> = {
    active: true,
    frameSeq: 1,
    timestampMs: 1000,
    sceneDiff: 0.01,
    settledMs: 50,
  };
  let lastSocket: FakeWebSocket | null = null;
  const spawnedSpeech: Array<{ text: string; proc: FakeSpeechProcess }> = [];
  const statusHistory: Array<{
    mode: FloatingBarMode;
    detail?: Record<string, unknown>;
  }> = [];
  const overlayTelemetry: HandoffOverlayTelemetry[] = [];
  const floatingCommands: Array<{
    command: string;
    payload?: Record<string, unknown>;
  }> = [];
  const focusableCalls: boolean[] = [];
  const restoredFocusApps: Array<unknown> = [];

  const config: AmbientCaptureConfig = {
    ...DEFAULT_AMBIENT_CAPTURE_CONFIG,
    handoff: {
      ...DEFAULT_AMBIENT_CAPTURE_CONFIG.handoff,
      ...(overrides?.config ?? {}),
    },
  };

  const addon: HandoffNativeAddon = {
    setHotkeyHandoffActive: mock(() => undefined),
    startHumanInterruptWatch: mock(() => undefined),
    updateHumanInterruptIgnoredPids: mock(() => undefined),
    setHumanInterruptActuationWindow: mock(() => undefined),
    drainHumanInterruptsJson: mock(() => JSON.stringify(humanQueue.splice(0))),
    stopHumanInterruptWatch: mock(() => undefined),
    startLiveScreenWatch: mock(() => undefined),
    stopLiveScreenWatch: mock(() => undefined),
    markLiveSceneBaseline: mock(() => undefined),
    pollLiveSceneStateJson: mock(() => JSON.stringify(sceneState)),
    grabLiveFrameJpegJson: mock(() =>
      JSON.stringify({
        base64: 'ZmFrZS1qcGVn',
        width: 1280,
        height: 720,
        frameSeq: 2,
        timestampMs: 2000,
      }),
    ),
    ocrLiveFrameJson: mock(() => '[]'),
    readActiveAppContextJson: mock(() =>
      JSON.stringify({
        bundleId: 'com.apple.calculator',
        appName: 'Calculator',
        pid: 777,
      }),
    ),
    startMicCapture: mock(() => undefined),
    stopMicCaptureJson: mock(() =>
      JSON.stringify({
        outputPath: '/tmp/ptt.wav',
        durationMs: 1400,
        sampleCount: 22400,
        digitalSilence: false,
        peakRms: 0.25,
      }),
    ),
    currentMicRms: mock(() => 0.18),
    startMicVadStream: mock(() => undefined),
    drainMicVadEventsJson: mock(() => JSON.stringify(vadQueue.splice(0))),
    setMicVadDucked: mock(() => undefined),
    stopMicVadStream: mock(() => undefined),
  };

  const floatingBar: HandoffFloatingBarPort = {
    showState: mock(() => undefined),
    sendMeter: mock(() => undefined),
    sendCommand: mock((command, payload) => {
      floatingCommands.push({ command, payload });
    }),
    setFocusableTemporarily: mock((focusable) => {
      focusableCalls.push(focusable);
    }),
  };

  const drawingOverlay: HandoffDrawingOverlayPort = {
    showOnActiveDisplay: mock(() => ({
      displayId: 42,
      bounds: { x: 0, y: 0, width: 1440, height: 900 },
    })),
    setInteractive: mock(() => undefined),
    clearCanvas: mock(() => undefined),
    sendHandoffTelemetry: mock((telemetry) => {
      overlayTelemetry.push(telemetry);
    }),
    hide: mock(() => undefined),
  };

  const fetchImpl = mock(async (input: string | URL | Request) => {
    const url = String(input);
    expect(url).toBe('http://127.0.0.1:4123/api/handoff/bootstrap');
    return new Response(
      JSON.stringify({
        ok: true,
        wsPath: '/ws/handoff',
        token: 'secret-tok-123',
        activeSession: null,
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }) as unknown as typeof fetch;

  const controller = new HandoffDesktopController({
    baseUrl: 'http://127.0.0.1:4123',
    getAddon: () => addon,
    getConfig: () => config,
    getActiveDisplayId: () => 42,
    floatingBar,
    drawingOverlay,
    setStatus: (mode, detail) => {
      statusHistory.push({ mode, detail });
    },
    restorePreviousAppFocus: (appCtx) => {
      restoredFocusApps.push(appCtx);
    },
    fetchImpl,
    createWebSocket: (url, options) => {
      lastSocket = new FakeWebSocket(url, options);
      return lastSocket;
    },
    spawnLocalSpeech: (text) => {
      const proc = new FakeSpeechProcess();
      spawnedSpeech.push({ text, proc });
      return proc;
    },
    processPid: overrides?.processPid ?? 9999,
    humanPollIntervalMs: 12,
    vadPollIntervalMs: 15,
    scenePollIntervalMs: 20,
  });

  return {
    controller,
    addon,
    floatingBar,
    drawingOverlay,
    statusHistory,
    overlayTelemetry,
    floatingCommands,
    focusableCalls,
    restoredFocusApps,
    spawnedSpeech,
    humanQueue,
    vadQueue,
    setSceneState: (next: Record<string, unknown>) => {
      sceneState = next;
    },
    getSocket: () => {
      if (!lastSocket) throw new Error('Expected WebSocket instance');
      return lastSocket;
    },
  };
}

const activeControllers: HandoffDesktopController[] = [];

afterEach(() => {
  while (activeControllers.length > 0) {
    activeControllers.pop()?.dispose();
  }
});

describe('HandoffDesktopController', () => {
  it('bootstraps WS, starts native watches passively, syncs MCP pid + actuation window, and forwards overlay telemetry', async () => {
    const h = createHarness();
    activeControllers.push(h.controller);

    const ok = await h.controller.startSession();
    expect(ok).toBe(true);
    expect(h.controller.isActive()).toBe(true);

    const ws = h.getSocket();
    expect(ws.url).toBe('ws://127.0.0.1:4123/ws/handoff?token=secret-tok-123');
    expect(ws.options.headers['x-lilka-handoff-token']).toBe('secret-tok-123');

    expect(h.drawingOverlay.showOnActiveDisplay).toHaveBeenCalledTimes(0);
    expect(h.addon.startLiveScreenWatch).toHaveBeenCalledWith(42, 9999);
    expect(h.addon.startHumanInterruptWatch).toHaveBeenCalledWith([9999]);
    expect(h.addon.setHotkeyHandoffActive).toHaveBeenCalledWith(true);

    expect(ws.sent[0]).toMatchObject({
      type: 'session.start',
      outputMode: 'text',
      activeApp: {
        bundleId: 'com.apple.calculator',
        appName: 'Calculator',
        pid: 777,
      },
    });
    expect(h.statusHistory.at(-1)?.mode).toBe('handoff_ready');

    // Server emits acting state with managedMcpPid -> updates ignored PIDs and enables actuation window.
    ws.emitServerEvent({
      type: 'session.state',
      sessionId: 'sess-1',
      status: 'acting',
      outputMode: 'text',
      topology: SAMPLE_TOPOLOGY,
      managedMcpPid: 5432,
      turnCount: 1,
      actionCount: 2,
    });
    expect(h.addon.updateHumanInterruptIgnoredPids).toHaveBeenCalledWith([9999, 5432]);
    expect(h.addon.setHumanInterruptActuationWindow).toHaveBeenCalledWith(true);
    expect(h.statusHistory.at(-1)?.mode).toBe('handoff_acting');

    // Non-clear overlay telemetry lazily opens DrawingOverlayWindow and forwards telemetry.
    ws.emitServerEvent({
      type: 'overlay.telemetry',
      sessionId: 'sess-1',
      telemetry: {
        kind: 'ripple',
        x: 320,
        y: 240,
        label: 'Click 8',
        tone: 'action',
        ttlMs: 1200,
      },
    });
    expect(h.drawingOverlay.showOnActiveDisplay).toHaveBeenCalledTimes(1);
    expect(h.overlayTelemetry.at(-1)).toMatchObject({
      kind: 'ripple',
      x: 320,
      y: 240,
      label: 'Click 8',
    });

    // Server completes session -> full cleanup & hide.
    ws.emitServerEvent({
      type: 'session.state',
      sessionId: 'sess-1',
      status: 'completed',
      outputMode: 'text',
      topology: SAMPLE_TOPOLOGY,
      managedMcpPid: null,
      turnCount: 1,
      actionCount: 2,
    });
    expect(h.controller.isActive()).toBe(false);
    expect(h.addon.stopLiveScreenWatch).toHaveBeenCalled();
    expect(h.addon.stopHumanInterruptWatch).toHaveBeenCalled();
    expect(h.addon.setHotkeyHandoffActive).toHaveBeenCalledWith(false);
    expect(h.drawingOverlay.hide).toHaveBeenCalled();
    expect(h.statusHistory.at(-1)?.mode).toBe('idle');

    // Starting a 2nd session immediately after completion works cleanly.
    const ok2 = await h.controller.startSession();
    expect(ok2).toBe(true);
    expect(h.controller.isActive()).toBe(true);
    await h.controller.stopSession();
    expect(h.controller.isActive()).toBe(false);
  });

  it('ignores physical mouse movement while ready and pauses immediately when acting/thinking', async () => {
    const h = createHarness({ config: { outputMode: 'voice' } });
    activeControllers.push(h.controller);
    await h.controller.startSession();
    const ws = h.getSocket();

    // Mouse movement while ready must NOT pause Handoff.
    h.humanQueue.push({
      action: 'human_mouse_interrupt',
      reason: 'mouse_move',
      sourcePid: 0,
      x: 100,
      y: 100,
      displacementPx: 40,
      timestampMs: 10000,
    });
    await new Promise((r) => setTimeout(r, 35));
    expect(ws.sent.some((m) => m.type === 'human.interrupt')).toBe(false);
    expect(h.statusHistory.at(-1)?.mode).toBe('handoff_ready');

    // Transition to acting and start local macOS `say` TTS playback.
    ws.emitServerEvent({
      type: 'session.state',
      sessionId: 'sess-1',
      status: 'acting',
      outputMode: 'voice',
      topology: SAMPLE_TOPOLOGY,
      managedMcpPid: null,
      turnCount: 1,
      actionCount: 1,
    });
    ws.emitServerEvent({
      type: 'tts.audio',
      sessionId: 'sess-1',
      audioBase64: null,
      mimeType: null,
      speakLocallyText: 'Abrindo a calculadora agora.',
    });
    expect(h.spawnedSpeech.length).toBe(1);
    expect(h.addon.setMicVadDucked).toHaveBeenCalledWith(true);

    // Inject physical human mouse movement during active execution.
    h.humanQueue.push({
      action: 'human_mouse_interrupt',
      reason: 'mouse_move',
      sourcePid: 0,
      x: 500,
      y: 400,
      displacementPx: 48,
      timestampMs: 12345,
    });
    await new Promise((r) => setTimeout(r, 35));

    const interruptMsg = ws.sent.find((m) => m.type === 'human.interrupt');
    expect(interruptMsg).toMatchObject({
      type: 'human.interrupt',
      source: 'mouse',
      timestampMs: 12345,
    });
    expect(h.spawnedSpeech[0]?.proc.killed).toBe(true);
    expect(h.addon.setMicVadDucked).toHaveBeenCalledWith(false);
    expect(h.statusHistory.at(-1)?.mode).toBe('handoff_paused');
  });

  it('polls live scene_diff and sends screen.scene_changed with JPEG + resets baseline once settled', async () => {
    const h = createHarness();
    activeControllers.push(h.controller);
    await h.controller.startSession();
    const ws = h.getSocket();

    // Below threshold initially -> should NOT emit.
    await new Promise((r) => setTimeout(r, 45));
    expect(ws.sent.some((m) => m.type === 'screen.scene_changed')).toBe(false);

    // Crosses sceneDiff >= 0.04 and settledMs >= 120 -> emits with JPEG and calls markLiveSceneBaseline().
    h.setSceneState({
      active: true,
      frameSeq: 7,
      timestampMs: 3000,
      sceneDiff: 0.19,
      settledMs: 180,
    });
    await new Promise((r) => setTimeout(r, 45));

    const sceneMsg = ws.sent.find((m) => m.type === 'screen.scene_changed');
    expect(sceneMsg).toMatchObject({
      type: 'screen.scene_changed',
      frameSeq: 7,
      sceneDiff: 0.19,
      settledMs: 180,
      frameJpegBase64: 'ZmFrZS1qcGVn',
      frameWidth: 1280,
      frameHeight: 720,
    });
    expect(h.addon.markLiveSceneBaseline).toHaveBeenCalled();
  });

  it('streams VAD events in hands-free mode with barge-in TTS cancellation and audio_file submission', async () => {
    const h = createHarness({
      config: { voiceInputMode: 'vad', outputMode: 'voice' },
    });
    activeControllers.push(h.controller);
    await h.controller.startSession();
    const ws = h.getSocket();

    expect(h.addon.startMicVadStream).toHaveBeenCalledTimes(1);

    // Put session into acting + play renderer TTS audio.
    ws.emitServerEvent({
      type: 'session.state',
      sessionId: 'sess-vad',
      status: 'acting',
      outputMode: 'voice',
      topology: SAMPLE_TOPOLOGY,
      managedMcpPid: null,
      turnCount: 1,
      actionCount: 1,
    });
    ws.emitServerEvent({
      type: 'tts.audio',
      sessionId: 'sess-vad',
      audioBase64: 'UklGRg==',
      mimeType: 'audio/mpeg',
      speakLocallyText: null,
    });
    expect(h.floatingCommands.at(-1)?.command).toBe('handoff-tts-play');
    expect(h.addon.setMicVadDucked).toHaveBeenCalledWith(true);

    // Speech onset triggers barge-in + stops TTS playback; chunk streams PCM16; speech_end submits WAV + JPEG.
    h.vadQueue.push(
      { kind: 'speech_start', timestampMs: 5000, rms: 0.22 },
      {
        kind: 'speech_chunk',
        timestampMs: 5032,
        pcm16Base64: 'AAAA',
        sampleRate: 16000,
      },
      {
        kind: 'speech_end',
        timestampMs: 5600,
        audioPath: '/tmp/utt-1.wav',
        durationMs: 600,
      },
    );
    await new Promise((r) => setTimeout(r, 40));

    expect(h.floatingCommands.some((c) => c.command === 'handoff-tts-stop')).toBe(true);
    expect(ws.sent.some((m) => m.type === 'human.interrupt' && m.source === 'barge_in')).toBe(true);
    expect(ws.sent.some((m) => m.type === 'input.audio_chunk' && m.pcm16Base64 === 'AAAA')).toBe(true);
    expect(ws.sent.find((m) => m.type === 'input.audio_file')).toMatchObject({
      type: 'input.audio_file',
      audioPath: '/tmp/utt-1.wav',
      durationMs: 600,
      frameJpegBase64: 'ZmFrZS1qcGVn',
    });
  });

  it('supports ink marks, quick text prompt with focus drop/restore, confirmations, PTT, and output mode switching', async () => {
    const h = createHarness({ config: { voiceInputMode: 'ptt' } });
    activeControllers.push(h.controller);
    await h.controller.startSession();
    const ws = h.getSocket();

    // Toggle ink mode, record a stroke, then submit quick text prompt.
    expect(h.controller.toggleInkMode()).toEqual({ active: true });
    expect(h.drawingOverlay.setInteractive).toHaveBeenLastCalledWith(true);
    h.controller.recordInkStroke({
      tool: 'pen',
      points: [
        [0.2, 0.3],
        [0.4, 0.5],
      ],
    });

    await h.controller.sendTextPrompt('Clica nesse botão');
    expect(h.focusableCalls.at(-1)).toBe(false);
    expect(h.restoredFocusApps.length).toBe(1);
    expect(h.drawingOverlay.setInteractive).toHaveBeenLastCalledWith(false);
    expect(h.drawingOverlay.clearCanvas).toHaveBeenCalled();

    const textMsg = ws.sent.find((m) => m.type === 'input.text');
    expect(textMsg).toMatchObject({
      type: 'input.text',
      text: 'Clica nesse botão',
      frameJpegBase64: 'ZmFrZS1qcGVn',
      inkMarks: [{ shape: 'pen', boxNorm: [0.2, 0.3, 0.2, 0.2], label: null }],
    });

    // Confirmation request + approval.
    ws.emitServerEvent({
      type: 'confirm.request',
      confirmation: {
        confirmationId: 'conf-42',
        sessionId: 'sess-1',
        action: { kind: 'click', label: 'Delete repo' },
        assessment: {
          level: 'confirm_user',
          reason: 'Destructive action',
          source: 'deterministic',
          possibleInjection: false,
        },
        createdAtMs: 9000,
      },
    });
    expect(h.statusHistory.at(-1)?.mode).toBe('handoff_confirm');
    h.controller.approveConfirmation('conf-42', true);
    expect(ws.sent.at(-1)).toEqual({
      type: 'confirm.decision',
      confirmationId: 'conf-42',
      approved: true,
    });

    // PTT voice capture inside Handoff.
    await h.controller.startPtt();
    expect(h.addon.startMicCapture).toHaveBeenCalledTimes(1);
    await h.controller.stopPtt();
    expect(ws.sent.some((m) => m.type === 'input.audio_file' && m.durationMs === 1400)).toBe(true);

    // Output mode switching.
    h.controller.setOutputMode('silent');
    expect(ws.sent.at(-1)).toEqual({
      type: 'session.set_output_mode',
      outputMode: 'silent',
    });
    expect(h.statusHistory.at(-1)?.detail?.outputMode).toBe('silent');

    // Stop session cleanly.
    await h.controller.stopSession();
    expect(h.controller.isActive()).toBe(false);
    expect(ws.closed).toBe(true);
  });

  it('stays active on unexpected WebSocket close, ignores stale session completion, and reconnects until explicitly stopped', async () => {
    const h = createHarness();
    activeControllers.push(h.controller);
    await h.controller.startSession();
    const firstSocket = h.getSocket();

    firstSocket.emitServerEvent({
      type: 'session.state',
      sessionId: 'sess-current',
      status: 'ready',
      outputMode: 'text',
      topology: SAMPLE_TOPOLOGY,
      managedMcpPid: null,
      turnCount: 0,
      actionCount: 0,
    });

    // Stale completion from an older sessionId must NOT close the live session.
    firstSocket.emitServerEvent({
      type: 'session.state',
      sessionId: 'sess-old',
      status: 'completed',
      outputMode: 'text',
      topology: SAMPLE_TOPOLOGY,
      managedMcpPid: null,
      turnCount: 0,
      actionCount: 0,
    });
    expect(h.controller.isActive()).toBe(true);

    // Unexpected server-side WS drop must keep Handoff active and reconnect automatically.
    firstSocket.close();
    expect(h.controller.isActive()).toBe(true);
    expect(h.statusHistory.at(-1)?.mode).toBe('handoff_paused');

    // Resume triggers immediate reconnect without waiting for full backoff.
    h.controller.resume();
    await new Promise((r) => setTimeout(r, 40));
    const reconnectedSocket = h.getSocket();
    expect(reconnectedSocket).not.toBe(firstSocket);
    expect(h.controller.isActive()).toBe(true);
    expect(reconnectedSocket.sent[0]).toMatchObject({ type: 'session.start' });

    // Only explicit stopSession terminates Handoff.
    await h.controller.stopSession();
    expect(h.controller.isActive()).toBe(false);
  });
});
