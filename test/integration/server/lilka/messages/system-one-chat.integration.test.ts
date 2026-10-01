import { afterEach, describe, expect, it } from 'bun:test';
import { AssistantStreamCollectorService } from '@/server/lilka/messages/domain/services/assistant-stream-collector.service';
import { ClosedExecutionCheckpointService } from '@/server/lilka/messages/domain/services/closed-execution-checkpoint.service';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { SystemOneCheckpointService } from '@/server/lilka/messages/domain/services/system-one-checkpoint.service';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { SystemOneChatAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-chat.adapter';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('System One normal chat adapter', () => {
  it('reconstructs a waiting normal run from its persisted checkpoint after a runtime restart', async () => {
    const rows = new Map<string, any>();
    const repository = {
      upsert: async (row: any) => {
        rows.set(row.id, row);
        return row;
      },
      update: async (id: string, change: any) => {
        const row = { ...rows.get(id), ...change };
        rows.set(id, row);
        return row;
      },
      findById: async (id: string) => rows.get(id) ?? null,
      claimClosedCheckpoint: async (id: string, version: number, checkpoint: any) => {
        const row = rows.get(id);
        if (row?.status !== 'waiting_input' || row.checkpointVersion !== version) return false;
        rows.set(id, {
          ...row,
          status: 'running',
          checkpointVersion: version + 1,
          closedCheckpoint: checkpoint,
        });
        return true;
      },
    };
    const makeService = (checkpoints: SystemOneCheckpointService, effects: { count: number }) =>
      new ConversationGenerationRunService(
        {
          execute: async function* (input: any) {
            if (!input.systemOneResume) {
              const pending = {
                requestId: 'request-restart',
                toolCallId: 'call-1',
                toolName: 'file_read',
                schema: {
                  type: 'object',
                  properties: { path: { type: 'string' } },
                  required: ['path'],
                },
                observations: [
                  {
                    toolCallId: 'old-call',
                    toolName: 'file_list',
                    ok: true,
                    result: 'package.json',
                  },
                ],
                completedEffectFingerprints: [JSON.stringify(['file_list', {}])],
              };
              const saved = await checkpoints.suspend({
                runId: input.generationRunId,
                ownerId: 'owner-1' as any,
                pending,
                startInput: {
                  conversationId: input.conversationId,
                  agentId: input.agentId,
                  userPrompt: input.userPrompt,
                },
              });
              yield {
                type: 'closed-input-request',
                requestId: pending.requestId,
                version: saved.version,
                schema: pending.schema,
              } as any;
              await checkpoints.waitForResume(input.generationRunId, input.abortSignal);
            } else {
              expect(input.systemOneResume.observations).toEqual([
                {
                  toolCallId: 'old-call',
                  toolName: 'file_list',
                  ok: true,
                  result: 'package.json',
                },
              ]);
              expect(input.systemOneResume.completedEffectFingerprints).toEqual([JSON.stringify(['file_list', {}])]);
              expect(input.systemOneResume.values).toEqual({
                path: 'package.json',
              });
              effects.count += 1;
              yield {
                type: 'tool-result',
                toolCallId: 'call-1',
                toolName: 'file_read',
                output: 'NestJS 11',
              } as any;
            }
            return 'done';
          },
        } as any,
        repository as any,
        { acquireGeneration: () => {}, releaseGeneration: () => {} } as any,
        { cancelPending: () => {} } as any,
        { info: () => {}, debug: () => {}, error: () => {} } as any,
        undefined,
        undefined,
        undefined,
        undefined,
        checkpoints,
      );
    const effects = { count: 0 };
    const first = makeService(new SystemOneCheckpointService(new ClosedExecutionCheckpointService(repository as any)), effects);
    const run = await first.start({
      conversationId: 'conversation-1' as any,
      agentId: 'agent-1' as any,
      userPrompt: 'Read package',
    });
    for (let i = 0; i < 30 && rows.get(run.runId)?.status !== 'waiting_input'; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(rows.get(run.runId).closedCheckpoint.startInput.userPrompt).toBe('Read package');
    first.onModuleDestroy();
    const restarted = makeService(new SystemOneCheckpointService(new ClosedExecutionCheckpointService(repository as any)), effects);
    try {
      await restarted.resumeClosedExecution({
        runId: run.runId,
        expectedVersion: 1,
        values: { path: 'package.json' },
      });
      for (let i = 0; i < 30 && rows.get(run.runId)?.status !== 'completed'; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
      expect(rows.get(run.runId).status).toBe('completed');
      expect(effects.count).toBe(1);
      const events: any[] = [];
      for await (const event of restarted.subscribe(run.runId)) events.push(event);
      expect(events.find((event) => event.type === 'tool-result')?.output).toBe('NestJS 11');
    } finally {
      restarted.onModuleDestroy();
    }
  });

  it('keeps a normal run waiting, validates resume and executes the pending effect once', async () => {
    const rows = new Map<string, any>();
    const repository = {
      upsert: async (row: any) => {
        rows.set(row.id, row);
        return row;
      },
      update: async (id: string, change: any) => {
        const row = { ...rows.get(id), ...change };
        rows.set(id, row);
        return row;
      },
      findById: async (id: string) => rows.get(id) ?? null,
      claimClosedCheckpoint: async (id: string, version: number, checkpoint: any) => {
        const row = rows.get(id);
        if (row?.status !== 'waiting_input' || row.checkpointVersion !== version) return false;
        rows.set(id, {
          ...row,
          status: 'running',
          checkpointVersion: version + 1,
          closedCheckpoint: checkpoint,
        });
        return true;
      },
    };
    const checkpoints = new SystemOneCheckpointService(new ClosedExecutionCheckpointService(repository as any));
    let effects = 0;
    const service = new ConversationGenerationRunService(
      {
        execute: async function* (input: any) {
          const pending = {
            requestId: 'request-1',
            toolCallId: 'call-1',
            toolName: 'file_read',
            schema: {
              type: 'object',
              properties: { path: { type: 'string' } },
              required: ['path'],
            },
            observations: [],
            completedEffectFingerprints: [],
          };
          const saved = await checkpoints.suspend({
            runId: input.generationRunId,
            ownerId: 'owner-1' as any,
            pending,
          });
          yield {
            type: 'closed-input-request',
            requestId: pending.requestId,
            version: saved.version,
            schema: pending.schema,
          } as any;
          const values = await checkpoints.waitForResume(input.generationRunId, input.abortSignal);
          effects += 1;
          yield {
            type: 'tool-result',
            toolCallId: pending.toolCallId,
            toolName: pending.toolName,
            output: values.path,
          } as any;
          return 'done';
        },
      } as any,
      repository as any,
      { acquireGeneration: () => {}, releaseGeneration: () => {} } as any,
      { cancelPending: () => {} } as any,
      { info: () => {}, debug: () => {}, error: () => {} } as any,
      undefined,
      undefined,
      undefined,
      undefined,
      checkpoints,
    );
    try {
      const run = await service.start({
        conversationId: 'conversation-1' as any,
        agentId: 'agent-1' as any,
        userPrompt: 'Read package',
      });
      for (let i = 0; i < 30 && !(await service.queryRunById(run.runId))?.waitingInput; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
      expect(rows.get(run.runId).status).toBe('waiting_input');
      expect((await service.queryRunById(run.runId))?.waitingInput).toMatchObject({ requestId: 'request-1', version: 1 });
      expect(effects).toBe(0);
      await expect(
        service.resumeClosedExecution({
          runId: run.runId,
          expectedVersion: 1,
          values: { path: 42 },
        }),
      ).rejects.toThrow();
      expect(rows.get(run.runId).status).toBe('waiting_input');
      await service.resumeClosedExecution({
        runId: run.runId,
        expectedVersion: 1,
        values: { path: 'package.json' },
      });
      for (let i = 0; i < 30 && rows.get(run.runId)?.status !== 'completed'; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
      expect(rows.get(run.runId).status).toBe('completed');
      expect(effects).toBe(1);
      const events: any[] = [];
      for await (const event of service.subscribe(run.runId)) events.push(event);
      expect(events.find((event) => event.type === 'tool-result')?.output).toBe('package.json');
    } finally {
      service.onModuleDestroy();
    }
  });

  it('excludes project-required tools from the System 1 tool set when there is no active project', async () => {
    // Problem B: without a project, guide discovery / conversation-scoped tools hard-require a
    // project and would fail at runtime. The tool-set building path must drop them so the model
    // never selects them and never hits "requires an active project".
    const permissions = [
      { kind: 'tool', tool: { name: 'list_guides' } },
      { kind: 'tool', tool: { name: 'read_guide' } },
      { kind: 'tool', tool: { name: 'search_guides' } },
      { kind: 'tool', tool: { name: 'list_recent_conversations' } },
      { kind: 'tool', tool: { name: 'file_read' } },
    ];
    const builtWith: string[][] = [];
    const makeAdapter = () =>
      new SystemOneChatAdapter(
        { resolve: async () => ({ toolPermissions: permissions, skills: [] }) } as any,
        {
          buildToolSet: async (received: any[]) => {
            builtWith.push(received.map((permission) => permission.tool?.name).filter(Boolean));
            return {};
          },
        } as any,
        {} as any,
        {} as any,
      );
    // The provider is asked for a decision after the tool set is built; return an immediate
    // `blocked` so the run terminates cleanly right after `buildToolSet` was recorded.
    globalThis.fetch = (async (_url: string | URL | Request, options?: RequestInit) => {
      const request = JSON.parse(String(options?.body));
      const questionId = Object.keys(request.questions)[0];
      return Response.json({ answers: { [questionId]: { type: 'choice', choice: 'blocked' } } });
    }) as typeof fetch;

    const runOnce = async (projectId?: string) => {
      const stream = makeAdapter().run({
        agent: { id: 'agent-1', defaultResponses: [] } as any,
        model: {
          name: 'jev-latest',
          provider: { name: 'typesafe', apiKey: 'test-key', baseUrl: 'https://api.typesafe.ai/v1' },
        } as any,
        userSettings: {} as any,
        userPrompt: 'List the guides',
        conversationId: 'conversation-1' as any,
        generationRunId: 'run-1' as any,
        projectId: projectId as any,
      } as any);
      let next = await stream.next();
      while (!next.done) next = await stream.next();
    };

    await runOnce(undefined);
    expect(builtWith.at(-1)).not.toContain('list_guides');
    expect(builtWith.at(-1)).not.toContain('read_guide');
    expect(builtWith.at(-1)).not.toContain('search_guides');
    expect(builtWith.at(-1)).not.toContain('list_recent_conversations');
    // Non project-scoped tools stay available.
    expect(builtWith.at(-1)).toContain('file_read');

    await runOnce('project-1');
    // With an active project the same project-scoped tools are kept.
    expect(builtWith.at(-1)).toContain('list_guides');
    expect(builtWith.at(-1)).toContain('list_recent_conversations');
    expect(builtWith.at(-1)).toContain('file_read');
  });
});

describe('Action Surface System One typed transport', () => {
  const adapter = () =>
    new SystemOneChatAdapter(
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      { buildToolSet: async () => ({}) } as any,
      {} as any,
      {} as any,
    );
  const run = async (provider = { name: 'typesafe', apiKey: 'test-key', baseUrl: 'https://api.typesafe.ai/v1' }) => {
    const stream = adapter().run({
      agent: { id: 'agent-1', defaultResponses: [] } as any,
      model: { name: 'jev-latest', interactionKind: 'choice', provider } as any,
      userSettings: {} as any,
      userPrompt: 'Inspect',
      conversationId: 'conversation-1',
      generationRunId: 'run-1',
    } as any);
    let next = await stream.next();
    while (!next.done) next = await stream.next();
    return next.value;
  };
  it('sends only choice questions and returns a blocked result', async () => {
    globalThis.fetch = (async (_url, options) => {
      const request = JSON.parse(String(options?.body));
      expect(Object.values(request.questions).every((question: any) => question.type === 'choice')).toBe(true);
      return Response.json({ answers: { next_action: { type: 'choice', choice: 'blocked' } } });
    }) as typeof fetch;
    expect((await run()).finishReason).toBe('blocked');
  });
  it('classifies non-OK transport failures with the reachable provider URL', async () => {
    globalThis.fetch = (async () => new Response('unavailable', { status: 503 })) as typeof fetch;
    await expect(run()).rejects.toThrow('SYSTEM_ONE_PROVIDER_UNREACHABLE: typesafe at https://api.typesafe.ai/v1/systemone (TYPESAFE_HTTP_503)');
  });
  it('does not include credential-bearing raw fetch errors in the surfaced message', async () => {
    globalThis.fetch = (async () => {
      throw new Error('Authorization: Bearer secret private.example body=private');
    }) as typeof fetch;
    const error = await run().then(
      () => undefined,
      (error: Error) => error,
    );
    expect(error?.message).toContain('connection failed');
    expect(error?.message).not.toContain('secret');
    expect(error?.message).not.toContain('private.example');
  });
  it('requires remote provider credentials before network access', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return Response.json({});
    }) as typeof fetch;
    await expect(run({ name: 'typesafe', apiKey: '', baseUrl: 'https://api.typesafe.ai/v1' })).rejects.toThrow('TYPESAFE_API_KEY_REQUIRED');
    expect(calls).toBe(0);
  });
  it('supports credential-free loopback Laya while preserving the remote auth requirement', async () => {
    globalThis.fetch = (async () => Response.json({ answers: { next_action: { type: 'choice', choice: 'blocked' } } })) as typeof fetch;
    expect((await run({ name: 'laya-local', apiKey: '', baseUrl: 'http://127.0.0.1:1235' })).finishReason).toBe('blocked');
    await expect(run({ name: 'laya-local', apiKey: '', baseUrl: 'https://untrusted.example' })).rejects.toThrow('TYPESAFE_API_KEY_REQUIRED');
  });
  it('propagates timeout and socket failure without treating them as a model decision', async () => {
    globalThis.fetch = (async () => {
      throw new DOMException('timeout', 'TimeoutError');
    }) as typeof fetch;
    await expect(run()).rejects.toThrow('SYSTEM_ONE_PROVIDER_UNREACHABLE');
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await expect(run()).rejects.toThrow('connection failed');
  });
});
