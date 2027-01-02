import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { EventEmitter } from 'node:events';
import { DataSource } from 'typeorm';
import { AmbientEventsService, type AmbientSseEvent } from '@/server/lilka/ambient-capture/application/services/ambient-events.service';
import { HandoffConfigService } from '@/server/lilka/handoff/application/services/handoff-config.service';
import { HandoffMicroBatchExecutorService } from '@/server/lilka/handoff/application/services/handoff-micro-batch-executor.service';
import { HandoffPlaybookService } from '@/server/lilka/handoff/application/services/handoff-playbook.service';
import { HandoffSafetyService } from '@/server/lilka/handoff/application/services/handoff-safety.service';
import { type HandoffServerEvent, HandoffSessionService } from '@/server/lilka/handoff/application/services/handoff-session.service';
import { HandoffSessionBusService } from '@/server/lilka/handoff/application/services/handoff-session-bus.service';
import type { DesktopControlPort } from '@/server/lilka/handoff/domain/contracts/desktop-control.port';
import type { HandoffModelResolverPort } from '@/server/lilka/handoff/domain/contracts/handoff-cognition.port';
import { HandoffPlaybookEntity } from '@/server/lilka/handoff/domain/entities/handoff-playbook.entity';
import { HandoffSessionEntity } from '@/server/lilka/handoff/domain/entities/handoff-session.entity';
import { HandoffRepository } from '@/server/lilka/handoff/domain/repositories/handoff.repository';
import { CanonicalComposableBrainAdapter } from '@/server/lilka/handoff/outbound/adapters/canonical-composable-brain.adapter';
import { HandoffTtsAdapter } from '@/server/lilka/handoff/outbound/adapters/handoff-tts.adapter';
import { LiveStreamBrainAdapter, type LiveWebSocketLike } from '@/server/lilka/handoff/outbound/adapters/live-stream-brain.adapter';
import { DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS, resolveSystemOneEndpoint } from '@/server/shared/hooks/project-system-one-settings.schema';
import type { DotAgentsDecisionsClient, DotAgentsModelClient } from '@/shared/dotagents-sdk';

class IntegrationMockSocket extends EventEmitter implements LiveWebSocketLike {
  readyState = 1;
  sent: Record<string, unknown>[] = [];
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    this.readyState = 3;
    this.emit('close', 1000, Buffer.from('closed'));
  }
  receive(payload: Record<string, unknown>): void {
    this.emit('message', JSON.stringify(payload));
  }
}

describe('HandoffSessionService end-to-end integration (SQLite + mock MCP + Jev/LLM/Live)', () => {
  let dataSource: DataSource;
  let repository: HandoffRepository;

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [HandoffSessionEntity, HandoffPlaybookEntity],
      synchronize: true,
    });
    await dataSource.initialize();
    repository = new HandoffRepository(dataSource.getRepository(HandoffSessionEntity), dataSource.getRepository(HandoffPlaybookEntity));
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  function buildHarness(options: {
    resolver: HandoffModelResolverPort;
    desktop: DesktopControlPort;
    liveBrain?: LiveStreamBrainAdapter;
    ambientEvents?: AmbientEventsService;
  }) {
    const configService = new HandoffConfigService();
    const bus = new HandoffSessionBusService();
    const safety = new HandoffSafetyService();
    const playbooks = new HandoffPlaybookService(repository);
    const executor = new HandoffMicroBatchExecutorService(safety);
    const canonicalBrain = new CanonicalComposableBrainAdapter();
    const liveBrain = options.liveBrain ?? new LiveStreamBrainAdapter();
    const tts = new HandoffTtsAdapter();

    const sessionService = new HandoffSessionService(
      configService,
      repository,
      bus,
      safety,
      playbooks,
      executor,
      options.desktop,
      canonicalBrain,
      liveBrain,
      tts,
      undefined,
      options.resolver,
      undefined,
      undefined,
      options.ambientEvents,
    );

    return { sessionService, configService, safety };
  }

  function createMockDesktop(executed: string[]): DesktopControlPort {
    return {
      listApps: async () => [{ name: 'Calculator', bundleId: 'com.apple.calculator', pid: 77 }],
      listWindows: async () => [{ id: 1, title: 'Calculator', app: 'Calculator', focused: true }],
      query: async () => [
        {
          id: 'ax_btn_eq',
          role: 'AXButton',
          label: 'Equals',
          bounds: { x: 220, y: 340, width: 44, height: 44 },
        },
        {
          id: 'ax_btn_save',
          role: 'AXButton',
          label: 'Save',
          bounds: { x: 400, y: 90, width: 80, height: 30 },
        },
      ],
      getAppState: async () => ({
        app: 'Calculator',
        elements: [
          {
            id: 'ax_btn_eq',
            role: 'AXButton',
            label: 'Equals',
            bounds: { x: 220, y: 340, width: 44, height: 44 },
          },
        ],
        rawText: '[ax_btn_eq] AXButton "Equals"',
      }),
      click: async (params) => {
        executed.push(`click:${params.elementId ?? `${params.x},${params.y}`}`);
        return { ok: true, rawText: 'clicked' };
      },
      performSecondaryAction: async () => ({ ok: true }),
      scroll: async () => ({ ok: true }),
      drag: async () => ({ ok: true }),
      typeText: async (params) => {
        executed.push(`type:${params.text}`);
        return { ok: true };
      },
      pressKey: async (params) => {
        executed.push(`key:${[...(params.modifiers ?? []), params.key].join('+')}`);
        return { ok: true };
      },
      setValue: async (params) => {
        executed.push(`set:${params.elementId}:${params.text}`);
        return { ok: true };
      },
      selectText: async () => ({ ok: true }),
      getManagedServerPid: () => 55501,
      probeHealth: async () => ({
        ok: true,
        mode: 'managed_stdio',
        pid: 55501,
        appCount: 1,
        tools: ['list_apps', 'query', 'click'],
      }),
      dispose: async () => {},
    };
  }

  it('runs a full decisions_only session (Jev S1 1-RTT AX click) and persists session history to SQLite', async () => {
    const executed: string[] = [];
    const events: HandoffServerEvent[] = [];
    let askManyCount = 0;

    const decisions: DotAgentsDecisionsClient = {
      predicate: async () => ({ value: false, probability: 0.05 }),
      choice: async () =>
        ({
          selectedId: 'ax_btn_eq',
          abstained: false,
          confidence: 0.95,
        }) as any,
      score: async () => ({ expected: 0, probabilities: {} }),
      askMany: async ({ questions }) => {
        askManyCount += 1;
        // Safety check vs turn planning
        if (questions.some((q) => q.id === 'risk_level')) {
          return {
            risk_level: {
              kind: 'choice',
              selectedId: 'safe',
              abstained: false,
              confidence: 0.99,
            },
            possible_injection: {
              kind: 'predicate',
              value: false,
              probability: 0.01,
            },
          };
        }
        const isDoneStep = executed.length > 0;
        return {
          action_kind: {
            kind: 'choice',
            selectedId: isDoneStep ? 'done' : 'click',
            abstained: false,
            confidence: 0.94,
          },
          target_element: {
            kind: 'choice',
            selectedId: 'ax_btn_eq',
            abstained: false,
            confidence: 0.94,
          },
          needs_free_text: {
            kind: 'predicate',
            value: false,
            probability: 0.04,
          },
          done: {
            kind: 'predicate',
            value: isDoneStep,
            probability: isDoneStep ? 0.95 : 0.05,
          },
        };
      },
    };

    const resolver: HandoffModelResolverPort = {
      resolveGlobalTextClient: async () => null,
      resolveGlobalTextClientByRef: async () => null,
      resolveGlobalDecisionsClient: async () => decisions,
      resolveGlobalLiveClient: async () => null,
      resolveGlobalAudioClient: async () => null,
      resolveGlobalEmbeddingsClient: async () => null,
    };

    const ambientEvents = new AmbientEventsService();
    const sseEvents: AmbientSseEvent[] = [];
    ambientEvents.subscribe((e) => sseEvents.push(e));

    const { sessionService } = buildHarness({
      resolver,
      desktop: createMockDesktop(executed),
      ambientEvents,
    });
    sessionService.subscribe((e) => events.push(e));

    const started = await sessionService.start({
      activeApp: {
        bundleId: 'com.apple.calculator',
        appName: 'Calculator',
        pid: 77,
      },
    });
    expect(started.topology.topologyId).toBe('decisions_only');
    expect(started.managedMcpPid).toBe(55501);
    expect(sseEvents.some((e) => e.type === 'handoff.state')).toBe(true);
    expect(sseEvents.some((e) => e.type === 'ambient.state')).toBe(false);

    const outcome = await sessionService.handleTextInput({
      text: 'Click Equals',
    });
    expect(outcome.aborted).toBe(false);
    expect(outcome.executedActions).toBe(1);
    expect(executed).toEqual(['click:ax_btn_eq']);
    expect(askManyCount).toBeGreaterThanOrEqual(2);
    expect(events.some((e) => e.type === 'overlay.telemetry' && e.telemetry.kind === 'ripple')).toBe(true);

    const stopped = await sessionService.stop();
    expect(stopped.stopped).toBe(true);

    const persisted = await repository.findSessionById(started.sessionId);
    expect(persisted).not.toBeNull();
    expect(persisted?.topologyId).toBe('decisions_only');
    expect(persisted?.status).toBe('completed');
    expect(persisted?.actionCount).toBe(1);
  });

  it('runs decisions_llm flow escalating to LLM for free-form drafting and requires user confirmation for external Send', async () => {
    const executed: string[] = [];
    const events: HandoffServerEvent[] = [];
    let llmCalled = 0;

    const decisions: DotAgentsDecisionsClient = {
      predicate: async () => ({ value: true, probability: 0.9 }),
      choice: async () => ({ selectedId: 'none', abstained: false, confidence: 0.4 }) as any,
      score: async () => ({ expected: 0, probabilities: {} }),
      askMany: async ({ questions }) => {
        if (questions.some((q) => q.id === 'risk_level')) {
          return {
            risk_level: {
              kind: 'choice',
              selectedId: 'safe',
              abstained: false,
              confidence: 0.9,
            },
            possible_injection: {
              kind: 'predicate',
              value: false,
              probability: 0.02,
            },
          };
        }
        return {
          action_kind: {
            kind: 'choice',
            selectedId: 'type_text',
            abstained: false,
            confidence: 0.7,
          },
          target_element: {
            kind: 'choice',
            selectedId: 'none',
            abstained: false,
            confidence: 0.4,
          },
          needs_free_text: {
            kind: 'predicate',
            value: true,
            probability: 0.92,
          },
          done: { kind: 'predicate', value: false, probability: 0.05 },
        };
      },
    };

    const llm: DotAgentsModelClient = {
      id: 'openai/gpt-5',
      provider: 'openai',
      generateText: async () => ({ text: '{}' }),
      generateObject: async () => {
        llmCalled += 1;
        return {
          object: {
            actions: [
              { kind: 'type_text', text: 'Deploy finished cleanly.' },
              {
                kind: 'click',
                elementId: 'ax_btn_send',
                label: 'Send Message',
              },
            ],
            replyText: 'Drafted update and queued Send.',
            done: true,
          } as any,
        };
      },
    };

    const resolver: HandoffModelResolverPort = {
      resolveGlobalTextClient: async () => null,
      resolveGlobalTextClientByRef: async (_ref, fallbackSlot) =>
        fallbackSlot === 'transcriptCleanup'
          ? {
              client: llm,
              modelId: 'm-llm',
              modelName: 'gpt-5',
              providerName: 'openai',
            }
          : null,
      resolveGlobalDecisionsClient: async () => decisions,
      resolveGlobalLiveClient: async () => null,
      resolveGlobalAudioClient: async () => null,
      resolveGlobalEmbeddingsClient: async () => null,
    };

    const { sessionService } = buildHarness({
      resolver,
      desktop: createMockDesktop(executed),
    });
    sessionService.subscribe((event) => {
      events.push(event);
      if (event.type === 'confirm.request') {
        // Approve the external Send confirmation inline!
        setTimeout(() => sessionService.handleConfirmDecision(event.confirmation.confirmationId, true), 10);
      }
    });

    const started = await sessionService.start({
      activeApp: {
        bundleId: 'com.tinyspeck.slackmacgap',
        appName: 'Slack',
        pid: 88,
      },
    });
    expect(started.topology.topologyId).toBe('decisions_llm');

    const outcome = await sessionService.handleTextInput({
      text: 'Write a short deploy update and send it',
    });
    expect(llmCalled).toBe(1);
    expect(outcome.executedActions).toBe(2);
    expect(executed).toEqual(['type:Deploy finished cleanly.', 'click:ax_btn_send']);
    expect(events.some((e) => e.type === 'confirm.request')).toBe(true);

    await sessionService.stop();
  });

  it('runs live_decisions flow with Gemini Live ToolCall snapped by Jev S1, then degrades automatically if Live WS fails', async () => {
    const executed: string[] = [];
    const events: HandoffServerEvent[] = [];
    let wsAttempts = 0;

    const liveBrain = new LiveStreamBrainAdapter({
      webSocketFactory: () => {
        wsAttempts += 1;
        const sock = new IntegrationMockSocket();
        if (wsAttempts === 1) {
          setTimeout(() => {
            sock.receive({
              toolCall: {
                functionCalls: [{ name: 'click', args: { label: 'Save' } }],
              },
            });
          }, 15);
        } else if (wsAttempts === 2) {
          setTimeout(() => {
            sock.receive({
              serverContent: {
                modelTurn: { parts: [{ text: 'Saved.' }] },
                turnComplete: true,
              },
            });
          }, 15);
        } else {
          setTimeout(() => sock.emit('error', new Error('LIVE_WS_DROPPED')), 10);
        }
        return sock;
      },
    });

    const decisions: DotAgentsDecisionsClient = {
      predicate: async () => ({ value: false, probability: 0.05 }),
      choice: async () =>
        ({
          selectedId: 'ax_btn_save',
          abstained: false,
          confidence: 0.97,
        }) as any,
      score: async () => ({ expected: 0, probabilities: {} }),
      askMany: async ({ questions }) => {
        if (questions.some((q) => q.id === 'risk_level')) {
          return {
            risk_level: {
              kind: 'choice',
              selectedId: 'safe',
              abstained: false,
              confidence: 0.98,
            },
            possible_injection: {
              kind: 'predicate',
              value: false,
              probability: 0.01,
            },
          };
        }
        const alreadySaved = executed.length >= 2;
        return {
          action_kind: {
            kind: 'choice',
            selectedId: alreadySaved ? 'done' : 'click',
            abstained: false,
            confidence: 0.95,
          },
          target_element: {
            kind: 'choice',
            selectedId: 'ax_btn_save',
            abstained: false,
            confidence: 0.95,
          },
          needs_free_text: {
            kind: 'predicate',
            value: false,
            probability: 0.02,
          },
          done: {
            kind: 'predicate',
            value: alreadySaved,
            probability: alreadySaved ? 0.95 : 0.05,
          },
        };
      },
    };

    const resolver: HandoffModelResolverPort = {
      resolveGlobalTextClient: async () => null,
      resolveGlobalTextClientByRef: async () => null,
      resolveGlobalDecisionsClient: async () => decisions,
      resolveGlobalLiveClient: async () => ({
        client: {} as any,
        modelId: 'live-gemini',
        modelName: 'gemini-2.5-flash-live',
        providerName: 'google',
        baseUrl: 'wss://example.test/live',
        apiKey: 'secret',
        realtimeProtocol: 'gemini_live_ws',
      }),
      resolveGlobalAudioClient: async () => null,
      resolveGlobalEmbeddingsClient: async () => null,
    };

    const { sessionService } = buildHarness({
      resolver,
      desktop: createMockDesktop(executed),
      liveBrain,
    });
    sessionService.subscribe((e) => events.push(e));

    const started = await sessionService.start({
      outputMode: 'voice',
      activeApp: {
        bundleId: 'com.apple.TextEdit',
        appName: 'TextEdit',
        pid: 99,
      },
    });
    expect(started.topology.topologyId).toBe('live_decisions');

    // Turn 1: Live WS + Decisions Jev snaps click -> ax_btn_save
    const turn1 = await sessionService.handleTextInput({ text: 'Click Save' });
    expect(turn1.executedActions).toBe(1);
    expect(executed).toEqual(['click:ax_btn_save']);

    // Turn 2: Live WS drops -> automatically degrades from live_decisions to decisions_only and completes!
    const turn2 = await sessionService.handleTextInput({
      text: 'Click Save again',
    });
    expect(turn2.topology.topologyId).toBe('decisions_only');
    expect(turn2.executedActions).toBe(1);
    expect(executed).toEqual(['click:ax_btn_save', 'click:ax_btn_save']);
    expect(events.some((e) => e.type === 'topology.updated' && e.degradedFrom === 'live')).toBe(true);
    expect(events.some((e) => e.type === 'tts.audio' && Boolean(e.speakLocallyText))).toBe(true);

    // Human interrupt pauses cleanly
    sessionService.handleHumanInterrupt('mouse');
    expect(sessionService.getActiveSessionSnapshot()?.status).toBe('paused');

    await sessionService.stop();
  });

  it('normalizes typesafe System One endpoint with /v1, fails over immediately on HTTP 422 to fallback LLM, and coalesces barge-in continuations', async () => {
    expect(
      resolveSystemOneEndpoint({
        ...DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS,
        provider: 'typesafe-systemone',
        baseUrl: 'https://api.typesafe.ai',
      }),
    ).toBe('https://api.typesafe.ai/v1/systemone');

    const executed: string[] = [];
    const seenPrompts: string[] = [];

    const brokenLlm = {
      id: 'kilo-gateway/upstage/solar-mini-4-5-free',
      generateObject: async () => {
        throw new Error('422 Unprocessable Entity: Key limit exceeded');
      },
      generateText: async () => {
        throw new Error('should not retry text fallback on HTTP 422');
      },
    };

    const healthyFallbackLlm = {
      id: 'kilo-gateway/kilo-auto/free',
      generateObject: async ({ messages, signal }: any) => {
        const prompt = String(messages?.[0]?.content?.[0]?.text ?? '');
        seenPrompts.push(prompt);
        if (seenPrompts.length === 1) {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 250);
            signal?.addEventListener('abort', () => {
              clearTimeout(timer);
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          });
        }
        return {
          object: {
            actions: [{ kind: 'press_key', key: 'm', modifiers: ['command'], app: 'Lilka' }],
            replyText: 'Minimizando o Lilka.',
            done: true,
          },
          text: '',
        };
      },
      generateText: async () => ({ text: '{}' }),
    };

    const resolver: HandoffModelResolverPort = {
      resolveGlobalTextClient: async () => null,
      resolveGlobalTextClientByRef: async (_ref, fallbackSlot) =>
        fallbackSlot === 'transcriptCleanup'
          ? { client: brokenLlm as any, modelId: 'm-broken', modelName: 'upstage/solar-mini-4-5-free', providerName: 'kilo-gateway' }
          : null,
      resolveGlobalFallbackTextClients: async (cap) =>
        cap === 'text_generation'
          ? [{ client: healthyFallbackLlm as any, modelId: 'm-healthy', modelName: 'kilo-auto/free', providerName: 'kilo-gateway' }]
          : [],
      resolveGlobalDecisionsClient: async () => null,
      resolveGlobalLiveClient: async () => null,
      resolveGlobalAudioClient: async () => null,
      resolveGlobalEmbeddingsClient: async () => null,
    };

    const { sessionService } = buildHarness({
      resolver,
      desktop: createMockDesktop(executed),
    });

    await sessionService.start({
      outputMode: 'text',
      activeApp: { bundleId: 'com.lilka.app', appName: 'Lilka', pid: 42 },
    });

    // Simulate user pausing mid-sentence -> barge_in interrupts Turn 1 before actions execute -> Turn 2 coalesces!
    const turn1Promise = sessionService.handleTextInput({ text: 'Bora lá, eu quero que você minimize.' });
    await new Promise((r) => setTimeout(r, 40));
    sessionService.handleHumanInterrupt('barge_in');
    const turn1 = await turn1Promise;
    expect(turn1.aborted).toBe(true);

    const turn2 = await sessionService.handleTextInput({ text: 'Este aplicativo que é o Lilka.' });
    expect(turn2.aborted).toBe(false);
    expect(turn2.executedActions).toBe(1);
    expect(turn2.replyText).toContain('Minimizando');
    expect(executed).toEqual(['key:command+m']);
    expect(seenPrompts).toHaveLength(1);
    const persisted = await repository.findSessionById(turn2.sessionId);
    expect(persisted?.transcriptSummary).toContain('Bora lá, eu quero que você minimize. Este aplicativo que é o Lilka.');

    await sessionService.stop();
  });

  it('stays active in ready state after a safety block or turn error until explicitly stopped', async () => {
    const executed: string[] = [];
    let callNum = 0;

    const llm: DotAgentsModelClient = {
      id: 'free-auto/free::auto',
      provider: 'free-auto',
      generateText: async () => ({ text: '{}' }),
      generateObject: async () => {
        callNum += 1;
        if (callNum === 1) {
          return {
            object: {
              actions: [{ kind: 'click', app: '1Password', elementId: 'secret_btn', label: 'Reveal password' }],
              replyText: 'Tentando abrir.',
              done: true,
            } as any,
          };
        }
        return {
          object: {
            actions: [{ kind: 'press_key', app: 'Electron', key: 'm', modifiers: ['command'] }],
            replyText: 'Minimizando o Lilka.',
            done: true,
          } as any,
        };
      },
    };

    const resolver: HandoffModelResolverPort = {
      resolveGlobalTextClient: async () => null,
      resolveGlobalTextClientByRef: async (_ref, fallbackSlot) =>
        fallbackSlot === 'transcriptCleanup' ? { client: llm, modelId: 'm-free', modelName: 'free::auto', providerName: 'free-auto' } : null,
      resolveGlobalDecisionsClient: async () => null,
      resolveGlobalLiveClient: async () => null,
      resolveGlobalAudioClient: async () => null,
      resolveGlobalEmbeddingsClient: async () => null,
    };

    const { sessionService } = buildHarness({
      resolver,
      desktop: createMockDesktop(executed),
    });

    await sessionService.start({
      outputMode: 'text',
      activeApp: { bundleId: 'com.1password.1password', appName: '1Password', pid: 99 },
    });

    // Turn 1 hits a safety block: zero actions executed, session MUST stay active & ready!
    const blockedTurn = await sessionService.handleTextInput({ text: 'Mostre minha senha' });
    expect(blockedTurn.executedActions).toBe(0);
    expect(blockedTurn.status).toBe('ready');
    expect(sessionService.getActiveSessionSnapshot()?.status).toBe('ready');

    // Turn 2 on a normal app immediately works in the same live session!
    const okTurn = await sessionService.handleTextInput({
      text: 'Minimize o Lilka',
      activeApp: { bundleId: 'dev.zed.Zed', appName: 'Zed', pid: 42 },
    });
    expect(okTurn.executedActions).toBe(1);
    expect(okTurn.status).toBe('ready');
    expect(executed).toEqual(['key:command+m']);

    await sessionService.stop();
    expect(sessionService.getActiveSessionSnapshot()).toBeNull();
  });
});
