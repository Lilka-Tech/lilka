import { describe, expect, it } from 'bun:test';
import { EventEmitter } from 'node:events';
import type { DesktopControlPort } from '@/server/lilka/handoff/domain/contracts/desktop-control.port';
import type { HandoffTurnInput } from '@/server/lilka/handoff/domain/contracts/handoff-cognition.port';
import { composeHandoffTopology } from '@/server/lilka/handoff/domain/engine/handoff-engine-composer';
import { LiveStreamBrainAdapter, LiveTransportError, type LiveWebSocketLike } from '@/server/lilka/handoff/outbound/adapters/live-stream-brain.adapter';
import type { DotAgentsDecisionsClient } from '@/shared/dotagents-sdk';

class MockLiveSocket extends EventEmitter implements LiveWebSocketLike {
  readyState = 1;
  sent: Record<string, unknown>[] = [];
  closed = false;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
    this.emit('close', 1000, Buffer.from('closed'));
  }

  receive(payload: Record<string, unknown>): void {
    this.emit('message', JSON.stringify(payload));
  }
}

function createTurnInput(overrides?: Partial<HandoffTurnInput>): HandoffTurnInput {
  const vector = {
    live: true,
    decisions: true,
    llm: false,
    image: false,
    voiceStt: false,
    voiceTts: false,
    liveProtocol: 'gemini_live_ws' as const,
  };
  const desktop: DesktopControlPort = {
    listApps: async () => [],
    listWindows: async () => [],
    query: async () => [{ id: 'ax_btn_save', role: 'AXButton', label: 'Save', bounds: { x: 420, y: 88, width: 72, height: 28 } }],
    getAppState: async () => ({ elements: [], rawText: '' }),
    click: async () => ({ ok: true }),
    performSecondaryAction: async () => ({ ok: true }),
    scroll: async () => ({ ok: true }),
    drag: async () => ({ ok: true }),
    typeText: async () => ({ ok: true }),
    pressKey: async () => ({ ok: true }),
    setValue: async () => ({ ok: true }),
    selectText: async () => ({ ok: true }),
    getManagedServerPid: () => null,
    probeHealth: async () => ({ ok: true, mode: 'managed_stdio', pid: null, appCount: 0, tools: [] }),
    dispose: async () => {},
  };

  return {
    sessionId: 'live-sess-1',
    turnIndex: 1,
    userPrompt: 'Click Save',
    outputMode: 'text',
    capabilityVector: vector,
    topology: composeHandoffTopology(vector),
    clients: {
      live: {
        client: {} as any,
        modelId: 'live-1',
        modelName: 'gemini-2.5-flash-live',
        providerName: 'google',
        baseUrl: 'wss://example.test/live',
        apiKey: 'test-key',
        realtimeProtocol: 'gemini_live_ws',
      },
    },
    desktop,
    activeApp: { bundleId: 'com.apple.TextEdit', appName: 'TextEdit', pid: 55 },
    history: [],
    maxBatchActions: 4,
    ...overrides,
  };
}

describe('LiveStreamBrainAdapter', () => {
  it('sends Gemini Live setup + intercepts ToolCall via Decisions Jev co-processor to snap exact AX element', async () => {
    let activeSocket!: MockLiveSocket;
    const adapter = new LiveStreamBrainAdapter({
      webSocketFactory: () => {
        activeSocket = new MockLiveSocket();
        setTimeout(() => {
          activeSocket.receive({
            toolCall: {
              functionCalls: [{ name: 'click', args: { label: 'Save' } }],
            },
          });
        }, 15);
        return activeSocket;
      },
    });

    const decisions: DotAgentsDecisionsClient = {
      predicate: async () => ({ value: false, probability: 0.05 }),
      choice: async () => ({ selectedId: 'ax_btn_save', abstained: false, confidence: 0.96 }) as any,
      score: async () => ({ expected: 0, probabilities: {} }),
      askMany: async () => ({
        risk_level: { kind: 'choice', selectedId: 'safe', abstained: false, confidence: 0.98 },
        possible_injection: { kind: 'predicate', value: false, probability: 0.02 },
      }),
    };

    const base = createTurnInput();
    const plan = await adapter.planTurn({
      ...base,
      clients: { ...base.clients, decisions },
    });

    expect(activeSocket.sent[0]).toHaveProperty('setup');
    const setup = activeSocket.sent[0].setup as Record<string, unknown>;
    expect(setup.contextWindowCompression).toBeDefined();
    expect(setup.sessionResumption).toBeDefined();

    expect(plan.usedPieces).toContain('live');
    expect(plan.usedPieces).toContain('decisions');
    expect(plan.actions).toHaveLength(1);
    expect(plan.actions[0].kind).toBe('click');
    expect(plan.actions[0].elementId).toBe('ax_btn_save');
    expect(plan.actions[0].x).toBe(456);
    expect(plan.actions[0].y).toBe(102);
  });

  it('cancels active Live WS turn immediately on barge-in AbortSignal', async () => {
    let activeSocket!: MockLiveSocket;
    const adapter = new LiveStreamBrainAdapter({
      webSocketFactory: () => {
        activeSocket = new MockLiveSocket();
        return activeSocket;
      },
      turnTimeoutMs: 5_000,
    });

    const controller = new AbortController();
    const promise = adapter.planTurn(createTurnInput({ signal: controller.signal }));
    setTimeout(() => controller.abort(new Error('barge_in')), 15);

    await expect(promise).rejects.toThrow();
    expect(activeSocket.closed).toBe(true);
  });

  it('throws LiveTransportError on WebSocket failure so HandoffSessionService can degrade seamlessly', async () => {
    const adapter = new LiveStreamBrainAdapter({
      webSocketFactory: () => {
        const sock = new MockLiveSocket();
        setTimeout(() => sock.emit('error', new Error('ECONNRESET')), 10);
        return sock;
      },
    });

    let caught: unknown;
    try {
      await adapter.planTurn(createTurnInput());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(LiveTransportError);
    expect((caught as LiveTransportError).failedPiece).toBe('live');
  });
});
