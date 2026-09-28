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

// Decision Card v2 (Phase A) — the shipped `createSystemOneGraphPreset()` is now
// SINGLE-DECISION and no longer drives the runtime's legacy `next_action` choice/tool loop.
// That loop stays DORMANT (the runtime code is untouched) and still executes legacy in-memory
// graphs. This suite reproduces the pre-Phase-A "next_action" preset as a RAW inline fixture
// (route (a): a legacy fixture, not schema-validated — the top-level schema now rejects the
// choice/tool kinds) so the dormant ordinary-chat Tool loop it asserts remains covered without
// any dependency on the shipped preset. Mirrors `system-one-engine.adapter.test.ts`.
const legacyPreset = (): DecisionGraphV1 =>
  ({
    version: 1,
    revision: 0,
    entryNodeId: 'next_action',
    maxSteps: 12,
    maxProviderCalls: 48,
    nodes: [
      {
        id: 'next_action',
        kind: 'choice',
        prompt: 'Choose the next action that best serves the user request.',
        enabled: true,
        order: 0,
        options: [{ id: 'blocked', description: 'Stop because no authorized action can make progress' }],
        sources: ['authorized_tools', 'default_responses', 'prior_results'],
      },
      {
        id: 'arguments',
        kind: 'choice',
        prompt: 'Choose schema-derived arguments for the selected Tool.',
        enabled: true,
        order: 1,
        options: [],
        sources: ['schema_arguments'],
      },
      { id: 'invoke_tool', kind: 'tool', toolId: 'selected', selectedCandidate: true, argumentSource: 'schema_choice' },
      { id: 'return_default', kind: 'terminal', result: 'completed', selectedCandidate: 'default_response', reason: 'Entregar a resposta pronta escolhida.' },
      {
        id: 'return_result',
        kind: 'terminal',
        result: 'completed',
        selectedCandidate: 'prior_result',
        reason: 'Entregar o resultado de uma Tool já executada.',
      },
      { id: 'blocked', kind: 'terminal', result: 'blocked', reason: 'Não foi possível atender ao pedido com as Tools disponíveis.' },
    ],
    edges: [
      { id: 'choose_tool', from: 'next_action', port: 'authorized_tools', to: 'arguments', priority: 0, enabled: true },
      { id: 'choose_default', from: 'next_action', port: 'default_responses', to: 'return_default', priority: 1, enabled: true },
      { id: 'choose_result', from: 'next_action', port: 'prior_results', to: 'return_result', priority: 2, enabled: true },
      { id: 'choose_blocked', from: 'next_action', port: 'blocked', to: 'blocked', priority: 3, enabled: true },
      { id: 'next_action_error', from: 'next_action', port: 'error', to: 'blocked', priority: 4, enabled: true },
      { id: 'next_action_abstain', from: 'next_action', port: 'abstain', to: 'blocked', priority: 5, enabled: true },
      { id: 'arguments_ready', from: 'arguments', port: 'selected', to: 'invoke_tool', priority: 0, enabled: true },
      { id: 'arguments_error', from: 'arguments', port: 'error', to: 'blocked', priority: 1, enabled: true },
      { id: 'arguments_abstain', from: 'arguments', port: 'abstain', to: 'blocked', priority: 2, enabled: true },
      { id: 'repeat_after_tool', from: 'invoke_tool', port: 'success', to: 'next_action', priority: 0, enabled: true },
      { id: 'repeat_after_error', from: 'invoke_tool', port: 'error', to: 'next_action', priority: 1, enabled: true },
    ],
    defaultResponses: [],
  }) as DecisionGraphV1;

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

  it('selects choice from the ordinary model sequence and persists the selected answer', async () => {
    const model = {
      id: 'choice-1',
      name: 'jev-latest',
      interactionKind: 'choice',
      provider: { name: 'typesafe' },
    };
    const agentGraph = legacyPreset();
    const capturedGraphs: unknown[] = [];
    const calls: string[] = [];
    let saved: any;
    const history: any[] = [];
    let userWrites = 0;
    let preparedHistory: any[] = [];
    let durableHistory: any[] = [];
    let signalFirstGraphReady = () => {};
    const firstGraphReady = new Promise<void>((resolve) => {
      signalFirstGraphReady = resolve;
    });
    let releaseFirstRun = () => {};
    const firstRunPaused = new Promise<void>((resolve) => {
      releaseFirstRun = resolve;
    });
    const useCase = new GenerateConversationStreamUseCase(
      { parse: (text: string) => [{ type: 'text', text }] } as any,
      {
        generateStream: () => {
          throw new Error('generative adapter must not run');
        },
      } as any,
      {} as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      {
        findHistoryByConversationId: async () => [...history],
        findContextHistoryByConversationId: async () => [...history],
        createUserConversationMessage: async (_id: string, _parts: unknown, _author: string, runId: string) => {
          userWrites += 1;
          const message = {
            id: 'user-1',
            role: 'user',
            generationRunId: runId,
          };
          history.push(message);
          return message;
        },
        createAssistantConversationMessage: async (_id: string, generation: any) => {
          saved = generation;
          return { id: 'assistant-1' };
        },
      } as any,
      {
        queryAgentById: async () => ({
          id: 'agent-1',
          name: 'Agent',
          systemPrompt: 'Answer from tools',
          model,
          decisionGraph: agentGraph,
          resolvedExecutionSequence: [{ type: 'model', entity: model }],
        }),
      } as any,
      {
        queryById: async () => ({ id: 'conversation-1' }),
        touch: async () => ({
          id: 'conversation-1',
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          projectId: null,
        }),
      } as any,
      {
        resolve: async (prompt: string) => ({
          prompt,
          parts: [],
          explicitSkills: [],
          fileMentions: [],
        }),
      } as any,
      { resolve: async () => [] } as any,
      new AssistantStreamCollectorService(),
      {
        execute: async (input: any) => {
          preparedHistory = input.history;
          durableHistory = input.durableHistory;
          return { history: [], excluded: [] };
        },
      } as any,
      { buildContext: async () => ({}) } as any,
      { get: () => null } as any,
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      {} as any,
      { hasPending: () => false, cancelPending: () => undefined } as any,
      { isPaused: () => false, clear: () => undefined } as any,
      new FallbackContinuationService(),
      {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {},
      } as any,
    );
    (useCase as any).systemOneChat = {
      run: (input: any) => {
        capturedGraphs.push(input.decisionGraph);
        calls.push(input.model.interactionKind, input.userPrompt, input.systemPrompt);
        return (async function* () {
          if (capturedGraphs.length === 1) {
            signalFirstGraphReady();
            await firstRunPaused;
          }
          yield {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'package_version',
            input: {},
          } as any;
          yield {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'package_version',
            output: '11.0.0',
          } as any;
          yield { type: 'text-delta', text: '11.0.0' } as any;
          yield { type: 'finish', finishReason: 'stop' } as any;
          return {
            text: '11.0.0',
            streamParts: [],
            finishReason: 'stop',
            providerMetadata: {
              engine: 'system-one',
              observations: [
                {
                  toolCallId: 'call-1',
                  toolName: 'package_version',
                  ok: true,
                  result: '11.0.0',
                },
              ],
              terminal: { source: 'tool_result', toolCallId: 'call-1' },
            },
          };
        })();
      },
    };
    const chunks: any[] = [];
    const firstRun = (async () => {
      for await (const chunk of useCase.execute({
        conversationId: 'conversation-1' as any,
        agentId: 'agent-1' as any,
        generationRunId: 'run-1' as any,
        userPrompt: 'Qual versão?',
      }))
        chunks.push(chunk);
    })();
    await firstGraphReady;
    agentGraph.revision = 9;
    agentGraph.edges.splice(0, 1);
    releaseFirstRun();
    await firstRun;
    expect(calls).toEqual(['choice', 'Qual versão?', 'Answer from tools']);
    expect(capturedGraphs[0]).toEqual(legacyPreset());
    expect(capturedGraphs[0]).not.toBe(agentGraph);
    expect(saved.text).toBe('11.0.0');
    expect(saved.providerMetadata.engine).toBe('system-one');
    expect(saved.providerMetadata.observations).toEqual([
      {
        toolCallId: 'call-1',
        toolName: 'package_version',
        ok: true,
        result: '11.0.0',
      },
    ]);
    expect(saved.providerMetadata.terminal).toEqual({
      source: 'tool_result',
      toolCallId: 'call-1',
    });
    expect(saved.streamParts.map((part: any) => part.type)).toEqual(['tool-call', 'tool-result', 'text-delta']);
    expect(saved.finishReason).toBe('stop');
    expect(chunks).toContainEqual({ type: 'text-delta', text: '11.0.0' });
    for await (const _chunk of useCase.execute({
      conversationId: 'conversation-1' as any,
      agentId: 'agent-1' as any,
      generationRunId: 'run-1' as any,
      userPrompt: 'Qual versão?',
      decisionGraphSnapshot: capturedGraphs[0] as any,
      systemOneResume: {
        requestId: 'request-1',
        toolCallId: 'call-2',
        toolName: 'package_version',
        schema: {},
        observations: [],
        completedEffectFingerprints: [],
        values: {},
      },
    })) {
      /* drain the reconstructed normal run */
    }
    expect(userWrites).toBe(1);
    expect(capturedGraphs[1]).toEqual(legacyPreset());
    expect(preparedHistory).toEqual([]);
    expect(durableHistory).toEqual([]);
    for await (const _chunk of useCase.execute({
      conversationId: 'conversation-1' as any,
      agentId: 'agent-1' as any,
      generationRunId: 'run-2' as any,
      userPrompt: 'Outra pergunta',
    })) {
      /* drain a new run after the Agent edit */
    }
    expect(capturedGraphs[2]).toMatchObject({ revision: 9 });
    expect(capturedGraphs[2]).toEqual(agentGraph);
    expect(capturedGraphs[0]).toMatchObject({ revision: 0 });
  });

  it('sends the ordinary text to TypeSafe choice, invokes an authorized Tool, then returns its result', async () => {
    const requests: Array<{ state: any; questions: any }> = [];
    const endpoints: string[] = [];
    let toolEffects = 0;
    let catalogReads = 0;
    const lifecycle: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request, options?: RequestInit) => {
      endpoints.push(String(url));
      const request = JSON.parse(String(options?.body));
      requests.push(request);
      const id =
        requests.length === 1
          ? 'tool:package_version'
          : Object.keys(request.questions.next_action.criteria).find((candidate) => candidate.startsWith('result:'));
      return Response.json({
        answers: { next_action: { type: 'choice', choice: id } },
      });
    }) as typeof fetch;
    const adapter = new SystemOneChatAdapter(
      {
        resolve: async () => {
          catalogReads += 1;
          return { toolPermissions: [], skills: [] };
        },
      } as any,
      {
        buildToolSet: async () => ({
          package_version: {
            description: 'Read package version',
            inputSchema: {},
            execute: async () => {
              toolEffects += 1;
              return '@nestjs/core 11.0.0';
            },
          },
        }),
      } as any,
      {} as any,
      {} as any,
    );
    const stream = adapter.run({
      agent: {
        id: 'agent-1',
        defaultResponses: [],
        systemPrompt: 'Use evidence',
      } as any,
      model: {
        name: 'jev-latest',
        provider: {
          name: 'typesafe',
          apiKey: 'test-key',
          baseUrl: 'https://api.typesafe.ai/v1',
        },
      } as any,
      userSettings: {} as any,
      userPrompt: 'Qual versão do NestJS?',
      systemPrompt: 'Use evidence',
      instructionBlocks: [
        {
          source: 'project-instructions',
          content: 'Respect workspace boundaries',
        },
        { source: 'conversation', content: 'Prior user message: dependencies' },
      ],
      userMessages: ['Earlier: project setup', 'Qual versão do NestJS?'],
      conversationId: 'conversation-1' as any,
      generationRunId: 'run-1' as any,
      onToolLifecycle: (event) => {
        lifecycle.push(`${event.phase}:${event.toolName}:${event.status}`);
      },
    });
    const chunks: any[] = [];
    let next = await stream.next();
    while (!next.done) {
      chunks.push(next.value);
      next = await stream.next();
    }
    expect(next.value.text).toBe('@nestjs/core 11.0.0');
    expect(next.value.providerMetadata.terminal).toMatchObject({
      source: 'tool_result',
      toolCallId: chunks.find((chunk) => chunk.type === 'tool-result')?.toolCallId,
    });
    expect(chunks.map((chunk) => chunk.type)).toEqual(['tool-call', 'tool-result', 'text-delta', 'finish']);
    expect(toolEffects).toBe(1);
    expect(catalogReads).toBeGreaterThanOrEqual(2);
    expect(endpoints).toEqual(['https://api.typesafe.ai/v1/systemone', 'https://api.typesafe.ai/v1/systemone']);
    expect(lifecycle).toEqual(['before:package_version:pending', 'after:package_version:completed']);
    expect(requests[0].state).toMatchObject({
      instructions: {
        agent: 'Use evidence',
        blocks: [
          {
            source: 'project-instructions',
            content: 'Respect workspace boundaries',
          },
        ],
      },
      context: [{ source: 'conversation', content: 'Prior user message: dependencies' }],
      userMessages: ['Earlier: project setup', 'Qual versão do NestJS?'],
    });
    expect(requests[1].state.instructions.agent).toBe('Use evidence');
    expect(requests[1].state.observations[0].result).toBe('@nestjs/core 11.0.0');
  });
});

describe('typed System One transport', () => {
  const adapter = () =>
    new SystemOneChatAdapter(
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      { buildToolSet: async () => ({}) } as any,
      {} as any,
      {} as any,
    );
  const graph = (kind: 'noul' | 'score', port: string) => ({
    version: 1 as const,
    revision: 4,
    entryNodeId: 'question',
    maxSteps: 3,
    maxProviderCalls: 2,
    nodes: [
      kind === 'noul'
        ? {
            id: 'question',
            kind: 'noul' as const,
            prompt: 'Done?',
            enabled: true,
            order: 0,
            threshold: 0.8,
          }
        : {
            id: 'question',
            kind: 'score' as const,
            prompt: 'Risk?',
            enabled: true,
            order: 0,
            legend: [
              { id: 'low', label: 'Low', value: 0 },
              { id: 'high', label: 'High', value: 1 },
            ],
            ranges: [{ id: 'high', minimum: 0.7, maximum: 1 }],
          },
      {
        id: 'terminal',
        kind: 'terminal' as const,
        result: 'completed' as const,
        reason: 'Done',
      },
    ],
    edges: [
      {
        id: 'route',
        from: 'question',
        port,
        to: 'terminal',
        priority: 0,
        enabled: true,
      },
    ],
  });
  const run = async (decisionGraph: ReturnType<typeof graph>, outputModalities: string[], provider?: { name: string; baseUrl: string; apiKey?: string }) => {
    const stream = adapter().run({
      agent: { id: 'agent-1', defaultResponses: [] } as any,
      decisionGraph: decisionGraph as any,
      model: {
        name: 'jev-latest',
        interactionKind: 'choice',
        outputModalities,
        provider: provider ?? {
          name: 'typesafe',
          apiKey: 'test-key',
          baseUrl: 'https://api.typesafe.ai/v1',
        },
      } as any,
      userSettings: {} as any,
      userPrompt: 'Evaluate',
      conversationId: 'conversation-1' as any,
      generationRunId: 'run-1' as any,
    });
    let next = await stream.next();
    while (!next.done) next = await stream.next();
    return next.value;
  };

  it('rejects an unsupported Noul before any provider call', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return Response.json({});
    }) as typeof fetch;
    await expect(run(graph('noul', 'match'), ['decision:choice'])).rejects.toThrow('SYSTEM_ONE_QUESTION_UNSUPPORTED:question:noul');
    expect(calls).toBe(0);
  });

  it('ignores a disabled unsupported question when checking model capabilities', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return Response.json({});
    }) as typeof fetch;
    const configured = graph('noul', 'match');
    const result = await run(
      {
        ...configured,
        entryNodeId: 'terminal',
        nodes: configured.nodes.map((node) => (node.kind === 'noul' ? { ...node, enabled: false } : node)),
      },
      ['decision:choice'],
    );
    expect(result.text).toBe('Done');
    expect(calls).toBe(0);
  });

  it('sends Noul and follows its configured match route', async () => {
    const requests: any[] = [];
    globalThis.fetch = (async (_url, options) => {
      requests.push(JSON.parse(String(options?.body)));
      return Response.json({
        answers: { question: { type: 'noul', noul: 0.9 } },
      });
    }) as typeof fetch;
    const result = await run(graph('noul', 'match'), ['decision:choice', 'decision:noul']);
    expect(requests[0].questions.question).toEqual({
      type: 'noul',
      instructions: 'Done?',
      criteria: {},
    });
    expect(result.text).toBe('Done');
    expect(result.providerMetadata?.graphRevision).toBe(4);
  });

  it('uses a credential-free loopback Laya decision endpoint and rejects an untrusted remote endpoint', async () => {
    const endpoints: string[] = [];
    globalThis.fetch = (async (url) => {
      endpoints.push(String(url));
      return Response.json({
        answers: { question: { type: 'noul', noul: 0.9 } },
      });
    }) as typeof fetch;
    const local = { name: 'laya-local', baseUrl: 'http://127.0.0.1:1235/v1' };
    expect((await run(graph('noul', 'match'), ['decision:noul'], local)).text).toBe('Done');
    expect(endpoints).toEqual(['http://127.0.0.1:1235/v1/systemone']);
    const rejected = await run(graph('noul', 'match'), ['decision:noul'], {
      name: 'laya-local',
      baseUrl: 'https://example.com/v1',
    }).then(
      () => {
        throw new Error('expected the untrusted remote to abort');
      },
      (error: unknown) => error as Error,
    );
    // A non-loopback Laya endpoint without credentials is a config failure: it must
    // abort the run (never reach the network), not silently route an error port.
    expect(rejected.message).toContain('SYSTEM_ONE_PROVIDER_UNREACHABLE');
    expect(rejected.message).toContain('TYPESAFE_API_KEY_REQUIRED');
    expect(endpoints).toHaveLength(1);
  });

  it('follows a configured abstain route when the provider omits the answer', async () => {
    globalThis.fetch = (async () => Response.json({ answers: {} })) as typeof fetch;
    const result = await run(graph('noul', 'abstain'), ['decision:noul']);
    expect(result.text).toBe('Done');
    expect(result.providerMetadata?.graphPath).toContainEqual(
      expect.objectContaining({
        nodeId: 'question',
        answer: { kind: 'abstain' },
      }),
    );
    expect(result.providerMetadata?.graphPath).toContainEqual(expect.objectContaining({ routeId: 'route' }));
  });

  it('terminates visibly when the provider abstains without an outgoing route', async () => {
    globalThis.fetch = (async () => Response.json({ answers: {} })) as typeof fetch;
    const result = await run(graph('noul', 'match'), ['decision:noul']);
    expect(result.finishReason).toBe('invalid_route');
    expect(result.providerMetadata?.terminal).toMatchObject({
      code: 'DECISION_GRAPH_ROUTE_MISSING:question',
    });
  });

  it('sends Score and follows its configured range', async () => {
    const requests: any[] = [];
    globalThis.fetch = (async (_url, options) => {
      requests.push(JSON.parse(String(options?.body)));
      return Response.json({
        answers: {
          question: {
            type: 'score',
            score: 0.9,
            probabilities: { 0: 0.1, 1: 0.9 },
          },
        },
      });
    }) as typeof fetch;
    const result = await run(graph('score', 'high'), ['decision:score']);
    expect(requests[0].questions.question).toEqual({
      type: 'score',
      instructions: 'Risk?',
      criteria: ['Low', 'High'],
    });
    expect(result.text).toBe('Done');
  });

  it('aborts the run with a surfaced provider-unreachable error on a non-OK HTTP transport failure', async () => {
    globalThis.fetch = (async () => new Response('unavailable', { status: 503 })) as typeof fetch;
    // A transport failure (the model never returned a valid decision response) must
    // abort the run so the client sees a real error — never route the graph `error`
    // port to an empty terminal. The surfaced message names the provider + endpoint.
    await expect(run(graph('noul', 'error'), ['decision:noul'])).rejects.toThrow(
      /SYSTEM_ONE_PROVIDER_UNREACHABLE: typesafe at https:\/\/api\.typesafe\.ai\/v1\/systemone \(TYPESAFE_HTTP_503\)/,
    );
  });

  it('aborts the run when the provider connection fails at the socket level', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await expect(run(graph('noul', 'error'), ['decision:noul'])).rejects.toThrow(
      /SYSTEM_ONE_PROVIDER_UNREACHABLE: typesafe at https:\/\/api\.typesafe\.ai\/v1\/systemone \(connection failed\)/,
    );
  });

  it('aborts the run when the provider API key is required', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return Response.json({});
    }) as typeof fetch;
    await expect(
      run(graph('noul', 'error'), ['decision:noul'], {
        name: 'typesafe',
        baseUrl: 'https://api.typesafe.ai/v1',
      }),
    ).rejects.toThrow(/SYSTEM_ONE_PROVIDER_UNREACHABLE:.*\(TYPESAFE_API_KEY_REQUIRED\)/);
    expect(calls).toBe(0);
  });

  it('still routes a genuine decode failure on a received response to the error port', async () => {
    // A real HTTP-200 response with a malformed answer shape is a genuine model
    // decision-error (not a transport failure): it must keep routing through the
    // graph `error` port instead of aborting the run.
    globalThis.fetch = (async () =>
      Response.json({
        answers: { question: { type: 'noul', noul: 'not-a-number' } },
      })) as typeof fetch;
    const result = await run(graph('noul', 'error'), ['decision:noul']);
    expect(result.text).toBe('Done');
    expect(result.providerMetadata?.graphPath).toContainEqual(
      expect.objectContaining({
        nodeId: 'question',
        effect: 'SYSTEM_ONE_PROVIDER_ERROR',
      }),
    );
    expect(result.providerMetadata?.graphPath).toContainEqual(expect.objectContaining({ routeId: 'route' }));
  });

  it('propagates a provider timeout without routing to the error port', async () => {
    globalThis.fetch = (async () => {
      throw new DOMException('request timed out', 'TimeoutError');
    }) as typeof fetch;
    await expect(run(graph('noul', 'error'), ['decision:noul'])).rejects.toThrow(/SYSTEM_ONE_PROVIDER_UNREACHABLE/);
  });

  it('surfaces a provider transport failure without persisting transport secrets', async () => {
    const secret = 'Bearer super-secret-token';
    globalThis.fetch = (async () => {
      throw new Error(`https://private.example/path Authorization: ${secret} body=private`);
    }) as typeof fetch;
    const surfaced = await run(graph('noul', 'error'), ['decision:noul']).then(
      () => {
        throw new Error('expected the run to abort');
      },
      (error: unknown) => error as Error,
    );
    // The surfaced message classifies the raw rejection into a safe reason and never
    // interpolates the secret-bearing fetch error text.
    expect(surfaced.message).not.toContain(secret);
    expect(surfaced.message).not.toContain('private.example');
    expect(surfaced.message).not.toContain('body=private');
    expect(surfaced.message).toContain('SYSTEM_ONE_PROVIDER_UNREACHABLE');
    expect(surfaced.message).toContain('connection failed');
  });

  it('carries the Agent system prompt and authorized Tool candidates into the configured choice request and routes a probabilities-only answer to the Tool', async () => {
    const requests: Array<{ state: any; questions: any }> = [];
    let toolEffects = 0;
    globalThis.fetch = (async (_url: string | URL | Request, options?: RequestInit) => {
      const request = JSON.parse(String(options?.body));
      requests.push(request);
      const criteria = request.questions.next_action?.criteria ?? {};
      const ids = Object.keys(criteria);
      const resultId = ids.find((id) => id.startsWith('result:'));
      if (resultId)
        return Response.json({
          answers: { next_action: { type: 'choice', choice: resultId } },
        });
      const toolId = ids.find((id) => id.startsWith('tool:'));
      // Provider returns probabilities only (no explicit `choice`), favoring the Tool with modest confidence.
      const probabilities = Object.fromEntries(ids.map((id) => [id, id === toolId ? 0.55 : 0.45 / Math.max(1, ids.length - 1)]));
      return Response.json({
        answers: { next_action: { type: 'choice', probabilities } },
      });
    }) as typeof fetch;
    const adapter = new SystemOneChatAdapter(
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      {
        buildToolSet: async () => ({
          package_version: {
            description: 'Read package version',
            inputSchema: {},
            execute: async () => {
              toolEffects += 1;
              return '@nestjs/core 11.0.0';
            },
          },
        }),
      } as any,
      {} as any,
      {} as any,
    );
    const stream = adapter.run({
      agent: {
        id: 'agent-1',
        defaultResponses: [],
        systemPrompt: 'Answer from tools',
      } as any,
      decisionGraph: legacyPreset() as any,
      model: {
        name: 'jev-latest',
        interactionKind: 'choice',
        outputModalities: ['decision:choice'],
        provider: {
          name: 'typesafe',
          apiKey: 'test-key',
          baseUrl: 'https://api.typesafe.ai/v1',
        },
      } as any,
      userSettings: {} as any,
      userPrompt: 'Qual versão do NestJS?',
      systemPrompt: 'Answer from tools',
      instructionBlocks: [
        {
          source: 'project-instructions',
          content: 'Respect workspace boundaries',
        },
      ],
      conversationId: 'conversation-1' as any,
      generationRunId: 'run-1' as any,
    });
    let next = await stream.next();
    while (!next.done) next = await stream.next();
    // The request the provider receives carries the Agent's system prompt and its authorized Tool candidate.
    expect(requests[0].state.instructions).toEqual({
      agent: 'Answer from tools',
      blocks: [
        {
          source: 'project-instructions',
          content: 'Respect workspace boundaries',
        },
      ],
    });
    expect(Object.keys(requests[0].questions.next_action.criteria)).toContain('tool:package_version');
    // A probabilities-only answer (no explicit choice) still routes by argmax to the Tool and returns its result.
    expect(toolEffects).toBe(1);
    expect(next.value.text).toBe('@nestjs/core 11.0.0');
    expect(next.value.providerMetadata?.terminal).toMatchObject({
      source: 'tool_result',
    });
  });
});
