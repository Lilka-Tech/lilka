import { describe, expect, it } from 'bun:test';
import { PassThrough } from 'node:stream';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import { ROUTING_ACTION_INVOKE_TOOL } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { FakeDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/fake-decision-model.adapter';
import type { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

/**
 * T30: proves ACP + shadow-mode System 1 (a) emits `decision.requested`/`decision.completed`
 * execution-trace telemetry through the *real* registry -> orchestrator -> coordinator pipeline
 * (a `FakeDecisionModelAdapter`, never a network call), and (b) never changes what is streamed
 * back to the caller compared to an agent with no System 1 configured at all — shadow mode is
 * strictly observational for the ACP transport (see `AcpStreamAdapter.startCognitiveTurn`).
 */

type WriteFn = (obj: unknown) => void;
type ScriptStep = (msg: any, write: WriteFn, ctx: Record<string, any>) => void | Promise<void>;

/** A minimal fake ACP subprocess driven by in-memory streams instead of a real child process. */
function createFakeAcpProcess(onLine: (line: string, write: WriteFn) => void | Promise<void>) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let buffer = '';
  const write: WriteFn = (obj) => stdout.write(`${JSON.stringify(obj)}\n`);

  stdin.on('data', (chunk: Buffer) => {
    buffer += chunk.toString();
    let idx = buffer.indexOf('\n');
    while (idx >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (line.trim()) void onLine(line, write);
      idx = buffer.indexOf('\n');
    }
  });

  return { stdin, stdout, stderr, kill: () => {} };
}

/** Runs one scripted step per line received from the adapter, in order. Identical steps produce identical ACP wire traffic across runs. */
function createScriptedAgent(steps: ScriptStep[]) {
  const received: any[] = [];
  const ctx: Record<string, any> = {};
  let index = 0;
  const process = createFakeAcpProcess(async (line, write) => {
    const msg = JSON.parse(line);
    received.push(msg);
    const step = steps[index];
    index += 1;
    if (step) await step(msg, write, ctx);
  });
  return { process, received, ctx };
}

function respondOk(): ScriptStep {
  return (msg, write) => write({ jsonrpc: '2.0', id: msg.id, result: {} });
}

function respondSessionNew(sessionId = 's1'): ScriptStep {
  return (msg, write) => write({ jsonrpc: '2.0', id: msg.id, result: { sessionId } });
}

/** Emits a `tool_call` session/update (as a real ACP agent would after choosing its own tool) then answers the prompt. */
function respondWithToolCallThenOk(toolName: string): ScriptStep {
  return (msg, write) => {
    write({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'tool_call', toolCallId: 'call-1', title: toolName, rawInput: { path: '/tmp/a.txt' } } },
    });
    write({ jsonrpc: '2.0', id: msg.id, result: {} });
  };
}

function createAgent(overrides: Record<string, any> = {}) {
  return {
    id: 'agent-1',
    type: AgentType.ACP,
    name: 'ACP Agent',
    description: 'External agent',
    systemPrompt: null,
    acpCommand: 'fake-acp-agent',
    acpArgs: null,
    acpEnv: null,
    toolCallPermissions: [],
    decisionMode: DecisionMode.NONE,
    decisionModelId: null,
    ...overrides,
  } as any;
}

function createProcessManager(process: unknown) {
  return { spawn: () => process } as any;
}

function createFileValidator() {
  return new FileValidationService(createPinoLoggerMock() as any);
}

function createWorkspaceDispatcher() {
  return { getSchema: () => null, execute: async () => ({}), listAll: () => [], has: () => false } as any;
}

function createToolRegistry() {
  return { get: () => undefined, getAll: () => ({}), register: () => undefined, unregister: () => undefined, values: () => [] } as any;
}

function createAcpStreamAdapter(overrides: { processManager?: any; cognitiveCoordinator?: any; moduleRef?: any } = {}) {
  return new AcpStreamAdapter(
    overrides.processManager ?? ({} as any),
    createFileValidator(),
    createWorkspaceDispatcher(),
    createToolRegistry(),
    { assertExecutableAllowed: () => undefined } as any,
    new AcpUserPromptCoordinator(),
    new StreamIdlePauseTracker(),
    createPinoLoggerMock() as any,
    overrides.moduleRef,
    undefined,
    undefined,
    undefined,
    // curationPolicy: `generateStream` throws if `taskId` is passed without one wired.
    { allowedTools: async () => null } as any,
    overrides.cognitiveCoordinator,
  );
}

type RecordedEvent = { traceId: string; type: string; modelCallId: string | null; payload: Record<string, unknown> };

/** Same fake used by `decision-telemetry.service.test.ts` (T25): captures every appended execution event in order. */
function createFakeExecutionTraces() {
  const events: RecordedEvent[] = [];
  const fake = {
    appendExecutionEvent: async (traceId: string, input: { type: string; modelCallId?: string | null; payload: Record<string, unknown> }) => {
      events.push({ traceId, type: input.type, modelCallId: input.modelCallId ?? null, payload: input.payload });
      return {} as never;
    },
  };
  return { events, executionTraces: fake as unknown as ExecutionTraceService };
}

/** Wires a *real* registry -> orchestrator -> coordinator pipeline against a `FakeDecisionModelAdapter`, sharing one `DecisionTelemetryService` (and its captured events) between the orchestrator's decision cycle and the coordinator's shadow-divergence check. */
function createRealCoordinator(config: { routingAction?: string; toolName?: string; confidence?: number } = {}) {
  const { events, executionTraces } = createFakeExecutionTraces();
  const telemetry = new DecisionTelemetryService(executionTraces);
  const registry = {
    resolve: async () => ({
      entity: {
        id: 'dm-1',
        name: 'fake',
        backendKind: DecisionBackendKind.FAKE,
        externalModelId: 'fake-deterministic',
        supportsSpeculativeFanOut: true,
        config: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'read_file', confidence: 0.95, ...config },
      },
      adapter: new FakeDecisionModelAdapter(),
    }),
  } as never;
  const orchestrator = new DecisionOrchestratorService(new RuntimeStateBuilderService(), new DecisionCandidateBuilderService(), registry, telemetry, {
    warn: () => {},
    error: () => {},
    info: () => {},
    debug: () => {},
  } as never);
  const coordinator = new CognitiveRuntimeTurnCoordinator(orchestrator, telemetry);
  return { coordinator, events };
}

async function drain<T>(gen: AsyncGenerator<any, T, unknown>): Promise<{ chunks: any[]; result: T }> {
  const chunks: any[] = [];
  let result!: T;
  while (true) {
    const next = await gen.next();
    if (next.done) {
      result = next.value;
      break;
    }
    chunks.push(next.value);
  }
  return { chunks, result };
}

/** Strips the nondeterministic `occurredAt` timestamp the adapter stamps onto tool chunks, so two runs can be compared by deep equality. */
function stripTimestamps(chunks: any[]): any[] {
  return chunks.map((chunk) => {
    if (chunk && typeof chunk === 'object' && 'occurredAt' in chunk) {
      const { occurredAt, ...rest } = chunk;
      return rest;
    }
    return chunk;
  });
}

describe('AcpStreamAdapter + cognitive runtime shadow mode (T30)', () => {
  it('emits decision.requested and decision.completed execution-trace events for the tool_routing domain', async () => {
    const { process } = createScriptedAgent([respondOk(), respondSessionNew(), respondWithToolCallThenOk('read_file')]);
    const { coordinator, events } = createRealCoordinator({ toolName: 'read_file', confidence: 0.95 });
    const adapter = createAcpStreamAdapter({ processManager: createProcessManager(process), cognitiveCoordinator: coordinator as any });
    const agent = createAgent({
      decisionMode: DecisionMode.SHADOW,
      decisionModelId: 'dm-1',
      decisionPolicy: { enabledDomains: ['tool_routing'] },
    });

    await drain(adapter.generateStream({ agent, history: [], userPrompt: 'inspect the file', taskId: 'task-1', traceId: 'trace-1' }));

    const requested = events.filter((event) => event.type === 'decision.requested');
    const completed = events.filter((event) => event.type === 'decision.completed');

    expect(requested).toHaveLength(1);
    expect(requested[0]).toMatchObject({ traceId: 'trace-1', payload: expect.objectContaining({ domain: 'tool_routing', backend: DecisionBackendKind.FAKE }) });

    expect(completed).toHaveLength(1);
    expect(completed[0]).toMatchObject({
      traceId: 'trace-1',
      payload: expect.objectContaining({ domain: 'tool_routing', selectedToolName: 'read_file', routingAction: ROUTING_ACTION_INVOKE_TOOL }),
    });
  });

  it('records a decision.shadow.divergence event that matches the tool the ACP subprocess actually chose', async () => {
    const { process } = createScriptedAgent([respondOk(), respondSessionNew(), respondWithToolCallThenOk('write_file')]);
    // The shadow model predicts `read_file`, but ACP itself picks `write_file` -> divergence.
    const { coordinator, events } = createRealCoordinator({ toolName: 'read_file', confidence: 0.95 });
    const adapter = createAcpStreamAdapter({ processManager: createProcessManager(process), cognitiveCoordinator: coordinator as any });
    const agent = createAgent({
      decisionMode: DecisionMode.SHADOW,
      decisionModelId: 'dm-1',
      decisionPolicy: { enabledDomains: ['tool_routing'] },
    });

    await drain(adapter.generateStream({ agent, history: [], userPrompt: 'inspect the file', traceId: 'trace-2' }));

    const divergence = events.find((event) => event.type === 'decision.shadow.divergence');
    expect(divergence).toBeDefined();
    expect(divergence?.payload).toMatchObject({ match: false, shadowToolName: 'read_file', actualToolName: 'write_file' });
  });

  it('streams byte-for-byte identical output whether or not shadow-mode System 1 is configured for the agent', async () => {
    const scriptFactory = () => [respondOk(), respondSessionNew(), respondWithToolCallThenOk('read_file')];

    const baseline = createScriptedAgent(scriptFactory());
    const baselineAdapter = createAcpStreamAdapter({ processManager: createProcessManager(baseline.process) });
    const baselineAgent = createAgent({ decisionMode: DecisionMode.NONE, decisionModelId: null });
    const { chunks: baselineChunks, result: baselineResult } = await drain(
      baselineAdapter.generateStream({ agent: baselineAgent, history: [], userPrompt: 'inspect the file', taskId: 'task-1', traceId: 'trace-3' }),
    );

    const shadow = createScriptedAgent(scriptFactory());
    const { coordinator } = createRealCoordinator({ toolName: 'read_file', confidence: 0.95 });
    const shadowAdapter = createAcpStreamAdapter({ processManager: createProcessManager(shadow.process), cognitiveCoordinator: coordinator as any });
    const shadowAgent = createAgent({
      decisionMode: DecisionMode.SHADOW,
      decisionModelId: 'dm-1',
      decisionPolicy: { enabledDomains: ['tool_routing'] },
    });
    const { chunks: shadowChunks, result: shadowResult } = await drain(
      shadowAdapter.generateStream({ agent: shadowAgent, history: [], userPrompt: 'inspect the file', taskId: 'task-1', traceId: 'trace-3' }),
    );

    expect(stripTimestamps(shadowChunks)).toEqual(stripTimestamps(baselineChunks));
    expect(shadowResult.finishReason).toBe(baselineResult.finishReason);
    expect(shadowResult.text).toBe(baselineResult.text);
    expect(shadow.received.map((message) => message.method)).toEqual(baseline.received.map((message) => message.method));
  });

  it('never invokes the coordinator (and streams normally) when the agent has no System 1 configured', async () => {
    const { process, received } = createScriptedAgent([respondOk(), respondSessionNew(), respondOk()]);
    const { coordinator, events } = createRealCoordinator();
    const adapter = createAcpStreamAdapter({ processManager: createProcessManager(process), cognitiveCoordinator: coordinator as any });
    const agent = createAgent({ decisionMode: DecisionMode.NONE, decisionModelId: null });

    const { result } = await drain(adapter.generateStream({ agent, history: [], userPrompt: 'hi', traceId: 'trace-4' }));

    expect(events).toHaveLength(0);
    expect(result.finishReason).toBe('stop');
    expect(received.some((message) => message.method === 'session/prompt')).toBe(true);
  });
});

describe('ACP execution strategy compatibility (CRP-01/19)', () => {
  it('reports the external-loop fallback while preserving the ACP result', async () => {
    const { process, received } = createScriptedAgent([respondOk(), respondSessionNew(), respondOk()]);
    const { coordinator } = createRealCoordinator();
    const adapter = createAcpStreamAdapter({ processManager: createProcessManager(process), cognitiveCoordinator: coordinator });
    const agent = createAgent({
      decisionMode: DecisionMode.AUTHORITY,
      decisionModelId: 'dm-1',
      executionStrategy: ExecutionStrategy.SYSTEM_1_FIRST,
      decisionPolicy: { enabledDomains: ['tool_routing'] },
    });
    let snapshot: any;
    const { result } = await drain(
      adapter.generateStream({
        agent,
        history: [],
        userPrompt: 'hi',
        onContextReady: (value) => {
          snapshot = value;
        },
      }),
    );
    expect(result.finishReason).toBe('stop');
    expect(received.some((message) => message.method === 'session/prompt')).toBe(true);
    expect(snapshot.requestMetadata.composition).toEqual({
      requestedController: 'closed',
      effectiveController: 'generative',
      primaryEngines: [],
      fallbackReason: 'transport_owns_loop',
    });
  });

  it('disables every System 1 request for System 2 Only despite a configured backend', async () => {
    const { process } = createScriptedAgent([respondOk(), respondSessionNew(), respondOk()]);
    const { coordinator, events } = createRealCoordinator();
    const adapter = createAcpStreamAdapter({ processManager: createProcessManager(process), cognitiveCoordinator: coordinator });
    const agent = createAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1', executionStrategy: ExecutionStrategy.SYSTEM_2_ONLY });
    const { result } = await drain(adapter.generateStream({ agent, history: [], userPrompt: 'hi', traceId: 'disabled' }));
    expect(events).toEqual([]);
    expect(result.finishReason).toBe('stop');
  });
});

it('ACP does not advertise project memory when injection is disabled', async () => {
  const { process } = createScriptedAgent([respondOk(), respondSessionNew(), respondWithToolCallThenOk('read_file')]);
  const candidates: unknown[] = [];
  const adapter = createAcpStreamAdapter({
    processManager: createProcessManager(process),
    moduleRef: { get: () => ({ findById: async () => ({ name: 'Project', injectMemoryContext: false }) }) },
    cognitiveCoordinator: {
      shouldParticipate: () => true,
      prepareTurn: async (input: any) => {
        candidates.push(input.memoryCandidates);
        return { shadowRecords: [] };
      },
      finalizeShadow: async () => {},
    },
  });
  await drain(
    adapter.generateStream({
      agent: createAgent({ decisionMode: DecisionMode.SHADOW, decisionModelId: 'fake' }),
      history: [],
      userPrompt: 'inspect',
      projectId: 'project',
    }),
  );
  expect(candidates).toEqual([[]]);
});
