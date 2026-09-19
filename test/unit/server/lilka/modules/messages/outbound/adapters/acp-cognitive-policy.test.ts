import { describe, expect, test } from 'bun:test';
import { PassThrough } from 'node:stream';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { canFallbackCognitiveLoop } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-fallback';
import { type CognitivePolicy, CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { assertConfiguredInvocation, withCognitivePolicy, withConfiguredInvocation } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const engine = { kind: 'acp', id: '00000000-0000-4000-8000-000000000001' } as const;
const other = { kind: 'acp', id: '00000000-0000-4000-8000-000000000002' } as const;
const decision = { kind: 'decision', id: '00000000-0000-4000-8000-000000000003' } as const;
type Request = { id: number; method: string };
type Reply = (message: unknown) => void;

function policy(route: Record<string, unknown> = {}): CognitivePolicy {
  return CognitivePolicySchema.parse({ version: 1, controller: 'generative', routes: { loop: { engines: [engine, other], timeoutMs: 2000, ...route } } });
}

function harness(script?: (request: Request, reply: Reply, attempt: number) => boolean | undefined) {
  let spawned = 0;
  let killed = 0;
  const invocations: unknown[] = [];
  const requests: Request[] = [];
  const events: Array<{ modelCallId?: string; payload: Record<string, unknown> }> = [];
  const telemetry = new DecisionTelemetryService({
    appendExecutionEvent: async (_id: string, event: (typeof events)[number]) => {
      events.push(event);
    },
  } as never);
  const logger = createPinoLoggerMock();
  const adapter = new AcpStreamAdapter(
    {
      spawn: (_agent: AgentEntity, signal?: AbortSignal) => {
        spawned++;
        const attempt = spawned;
        invocations.push(assertConfiguredInvocation());
        const stdin = new PassThrough();
        const stdout = new PassThrough();
        const stderr = new PassThrough();
        const kill = () => {
          killed++;
          stdout.end();
        };
        signal?.addEventListener('abort', kill, { once: true });
        let buffer = '';
        const reply: Reply = (value) => {
          // A child process answers on a later I/O turn. Synchronous PassThrough replies
          // leave Bun's setImmediate poll waiting on unrelated test deadlines.
          setTimeout(() => {
            if (!stdout.writableEnded) stdout.write(`${JSON.stringify(value)}\n`);
          }, 0);
        };
        stdin.on('data', (bytes: Buffer) => {
          buffer += bytes.toString();
          let end = buffer.indexOf('\n');
          while (end >= 0) {
            const request = JSON.parse(buffer.slice(0, end)) as Request;
            buffer = buffer.slice(end + 1);
            requests.push(request);
            if (!script?.(request, reply, attempt) && typeof request.id === 'number') {
              reply({ jsonrpc: '2.0', id: request.id, result: request.method === 'session/new' ? { sessionId: `test-${attempt}` } : {} });
            }
            end = buffer.indexOf('\n');
          }
        });
        return { stdin, stdout, stderr, kill };
      },
    } as never,
    new FileValidationService(logger as never),
    { getSchema: () => null, execute: async () => ({}), listAll: () => [], has: () => false } as never,
    { get: () => undefined, getAll: () => ({}), register: () => undefined, unregister: () => undefined, values: () => [] } as never,
    { assertExecutableAllowed: () => undefined } as never,
    new AcpUserPromptCoordinator(),
    new StreamIdlePauseTracker(),
    logger as never,
    undefined,
    undefined,
    undefined,
    undefined,
    { allowedTools: async () => null } as never,
    undefined,
    undefined,
    telemetry,
  );
  const run = (cognitivePolicy: CognitivePolicy | null = policy(), options: Partial<Parameters<AcpStreamAdapter['generateStream']>[0]> = {}) =>
    adapter.generateStream({
      agent: { id: 'agent', name: 'External', type: AgentType.ACP, acpCommand: 'fake', toolCallPermissions: [], cognitivePolicy } as unknown as AgentEntity,
      history: [],
      userPrompt: 'Run',
      engine,
      traceId: 'trace',
      modelCallId: 'call',
      ...options,
    });
  return {
    adapter,
    run,
    events,
    invocations,
    requests,
    get spawned() {
      return spawned;
    },
    get killed() {
      return killed;
    },
  };
}

async function collect(stream: ReturnType<AcpStreamAdapter['generateStream']>, chunks: MessageStreamChunk[] = []) {
  while (true) {
    const next = await stream.next();
    if (next.done) return next.value;
    chunks.push(next.value);
  }
}

describe('explicit ACP loop policy (CRU-05/06/12/23/26)', () => {
  test('guards real connection opening and reuses only a warm connection bound to the same configured engine', async () => {
    const fixture = harness();
    const saved = policy();
    const agent = { id: 'agent', name: 'External', acpCommand: 'fake', toolCallPermissions: [], cognitivePolicy: saved } as unknown as AgentEntity;
    await expect(withCognitivePolicy(saved, () => fixture.adapter.openConnection({ agent }))).rejects.toThrow('unconfigured_invocation');
    expect(fixture.spawned).toBe(0);
    const connection = await withCognitivePolicy(saved, () => withConfiguredInvocation(engine, 'loop', () => fixture.adapter.openConnection({ agent })));
    expect(connection.cognitiveEngineRef).toEqual(engine);
    await expect(collect(fixture.run(saved, { agent, connection: { ...connection, cognitiveEngineRef: other } }))).rejects.toThrow(
      'acp_connection_engine_mismatch',
    );
    const result = await collect(fixture.run(saved, { agent, connection }));
    expect(result.finishReason).toBe('stop');
    expect(fixture.spawned).toBe(1);
  });
  test('dispatches one configured ACP engine and records journal provenance without legacy strategy overrides', async () => {
    const fixture = harness();
    const saved = policy();
    const result = await collect(
      fixture.run(saved, {
        agent: {
          id: 'agent',
          name: 'External',
          acpCommand: 'fake',
          toolCallPermissions: [],
          cognitivePolicy: saved,
          executionStrategy: ExecutionStrategy.SYSTEM_1_ONLY,
        } as unknown as AgentEntity,
      }),
    );
    expect(result.finishReason).toBe('stop');
    expect(fixture.invocations).toEqual([{ engine, operation: 'loop' }]);
    expect(fixture.events.map((event) => event.payload.outcome)).toEqual(['requested', 'completed']);
    expect(fixture.events.every((event) => event.modelCallId === 'call' && event.payload.source === 'explicit')).toBe(true);
  });

  test('rejects missing reference, closed control and independent action routes before spawning', async () => {
    const fixture = harness();
    await expect(collect(fixture.run(policy(), { engine: undefined }))).rejects.toThrow('acp_engine_reference_required');
    await expect(collect(fixture.run(CognitivePolicySchema.parse({ ...policy(), controller: 'closed' })))).rejects.toThrow('acp_requires_external_loop');
    for (const operation of ['tool_selection', 'tool_arguments', 'subagent_selection', 'workflow_transition']) {
      const saved = CognitivePolicySchema.parse({ ...policy(), routes: { ...policy().routes, [operation]: { engines: [decision] } } });
      await expect(collect(fixture.run(saved))).rejects.toThrow(`external_loop_cannot_apply:${operation}`);
    }
    expect(fixture.spawned).toBe(0);
  });

  test('retries only the declared number of startup errors when the trigger permits recovery', async () => {
    const fixture = harness((request, reply, attempt) => {
      if (request.method === 'initialize' && attempt === 1) {
        reply({ jsonrpc: '2.0', id: request.id, error: { code: -32603, message: 'startup failed' } });
        return true;
      }
    });
    expect((await collect(fixture.run(policy({ maxRetries: 1, fallbackOn: ['error'] })))).finishReason).toBe('stop');
    expect(fixture.spawned).toBe(2);
    expect(fixture.events.map((event) => event.payload.outcome)).toEqual(['requested', 'rejected', 'retry', 'requested', 'completed']);
  });

  test('rejects independent model helpers before stream dispatch or direct connection spawn (CRU-05/06/27)', async () => {
    const fixture = harness();
    for (const operation of ['reasoning', 'generation', 'coding', 'memory_write']) {
      const saved = CognitivePolicySchema.parse({
        ...policy(),
        routes: { ...policy().routes, [operation]: { engines: [{ kind: 'model', id: decision.id }] } },
      });
      await expect(collect(fixture.run(saved))).rejects.toThrow(`external_loop_cannot_apply:${operation}`);
      const agent = { id: 'agent', name: 'External', acpCommand: 'fake', toolCallPermissions: [], cognitivePolicy: saved } as unknown as AgentEntity;
      await expect(withCognitivePolicy(saved, () => withConfiguredInvocation(engine, 'loop', () => fixture.adapter.openConnection({ agent })))).rejects.toThrow(
        `external_loop_cannot_apply:${operation}`,
      );
    }
    expect(fixture.spawned).toBe(0);
    expect(fixture.requests).toEqual([]);
  });

  test('does not borrow the legacy startup retries when error fallback is deliberately disabled', async () => {
    const fixture = harness((request, reply) => {
      if (request.method === 'initialize') {
        reply({ jsonrpc: '2.0', id: request.id, error: { code: -32603, message: 'startup failed' } });
        return true;
      }
    });
    await expect(collect(fixture.run(policy({ maxRetries: 2, fallbackOn: [] })))).rejects.toThrow();
    expect(fixture.spawned).toBe(1);
    expect(fixture.events.some((event) => event.payload.outcome === 'retry')).toBe(false);
  });

  test('enforces timeout during startup, aborts transport and retries only when timeout is allowed', async () => {
    const fixture = harness((request) => request.method === 'initialize');
    const saved = policy({ timeoutMs: 100, maxRetries: 1, fallbackOn: ['timeout'] });
    let failure: unknown;
    try {
      await collect(fixture.run(saved));
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({ name: 'TimeoutError', code: 'cognitive_engine_timeout' });
    expect(fixture.spawned).toBe(2);
    expect(fixture.killed).toBeGreaterThanOrEqual(2);
    expect(canFallbackCognitiveLoop(saved, failure, false)).toBe(true);
  });

  test('never replays a timed-out prompt because the ACP may have performed a tool effect before reporting it', async () => {
    const fixture = harness((request) => request.method === 'session/prompt');
    const saved = policy({ timeoutMs: 100, maxRetries: 2, fallbackOn: ['timeout'] });
    let failure: unknown;
    try {
      await collect(fixture.run(saved));
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({ name: 'TimeoutError', cognitiveLoopCommitted: true });
    expect(fixture.spawned).toBe(1);
    expect(canFallbackCognitiveLoop(saved, failure, false)).toBe(false);
    expect(fixture.events.at(-1)?.payload.reason).toBe('timeout_after_prompt_or_output');
  });

  test('propagates cancellation without retries or fallback', async () => {
    const controller = new AbortController();
    const reason = new DOMException('Stop requested', 'AbortError');
    const fixture = harness((request) => {
      if (request.method === 'session/prompt') {
        setTimeout(() => controller.abort(reason), 10);
        return true;
      }
    });
    await expect(collect(fixture.run(policy({ maxRetries: 2, fallbackOn: ['error', 'timeout'] }), { abortSignal: controller.signal }))).rejects.toBe(reason);
    expect(fixture.spawned).toBe(1);
    expect(fixture.events.at(-1)?.payload.reason).toBe('cancelled');
  });

  test('preserves output and prevents recovery after a visible response', async () => {
    let failPrompt: (() => void) | undefined;
    const fixture = harness((request, reply) => {
      if (request.method !== 'session/prompt') return;
      reply({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Kept output' } } },
      });
      failPrompt = () => reply({ jsonrpc: '2.0', id: request.id, error: { code: -32603, message: 'late failure' } });
      return true;
    });
    const stream = fixture.run(policy({ maxRetries: 2, fallbackOn: ['error'] }));
    const published = await stream.next();
    expect(published).toEqual({ done: false, value: { type: 'text-delta', text: 'Kept output' } });
    expect(failPrompt).toBeDefined();
    failPrompt?.();
    await expect(collect(stream)).rejects.toMatchObject({ cognitiveLoopCommitted: true, message: expect.stringContaining('late failure') });
    expect(fixture.spawned).toBe(1);
  });
});
