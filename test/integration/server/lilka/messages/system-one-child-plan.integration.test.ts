import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { CognitiveContextSelectionContract } from '@/server/lilka/messages/domain/contracts/cognitive-context-selection.contract';
import { KnowledgeContextContract } from '@/server/lilka/messages/domain/contracts/knowledge-context.contract';
import { MemoryContextContract } from '@/server/lilka/messages/domain/contracts/memory-context.contract';
import { StableAgentLifecycle } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { AdvisorExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/advisor-executor.adapter';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { SystemOneChatAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-chat.adapter';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { resolveAdvisorPolicy } from '@/server/shared/types/advisor-policy';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

const originalFetch = globalThis.fetch;
let database: DataSource;
beforeAll(async () => {
  database = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [LILKA_SQLITE_ENTITIES] }).initialize();
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});
afterAll(async () => {
  await database.destroy();
});

describe('System One Agent Tool child plan', () => {
  it('executes the named child Engine, Tool and Hook plan and returns its result on the parent Tool call', async () => {
    const projectId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const parentId = crypto.randomUUID();
    const childId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const parentModel = {
      id: crypto.randomUUID(),
      name: 'jev-latest',
      interactionKind: 'choice',
      provider: { name: 'typesafe', apiKey: 'test-key', baseUrl: 'https://api.typesafe.ai' },
    };
    const childModel = { id: crypto.randomUUID(), name: 'child-model', provider: { name: 'test' } };
    const policy = resolveAdvisorPolicy({ permissions: { toolNames: ['child_lookup'] } });
    const advisorPermission = { kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: childId, advisorAgent: { name: 'Research' }, advisorPolicy: policy };
    const childPermission = { kind: ToolCallPermissionKind.TOOL, tool: { name: 'child_lookup' } };
    const parent = {
      id: parentId,
      name: 'Parent',
      model: parentModel,
      resolvedExecutionSequence: [{ type: 'model', id: parentModel.id, entity: parentModel }],
      defaultResponses: [],
      toolCallPermissions: [advisorPermission, childPermission],
      scopeProjectId: projectId,
    };
    const child = {
      id: childId,
      name: 'Research',
      model: childModel,
      resolvedExecutionSequence: [{ type: 'model', id: childModel.id, entity: childModel }],
      toolCallPermissions: [childPermission],
      scopeProjectId: projectId,
    };
    const childHookId = crypto.randomUUID();
    const parentHookId = crypto.randomUUID();
    const repository = new HookConfigurationRepository(database);
    for (const [agentId, actionId] of [
      [parentId, parentHookId],
      [childId, childHookId],
    ]) {
      await repository.createDefinition(
        { ownerType: 'agent', ownerId: agentId, event: 'tool_calling_before', resolution: 'compose', enabled: true, order: 0, revision: 1 },
        [
          {
            id: actionId,
            kind: 'transform',
            enabled: true,
            order: 0,
            condition: null,
            config: { id: actionId, kind: 'transform', enabled: true, order: 0, condition: null, transform: { type: 'transform', id: 'test' }, config: {} },
            failurePolicy: { kind: 'stop' },
            revision: 1,
          },
        ],
      );
    }
    const hooks: Array<{ actionId: string; agentId?: string }> = [];
    const sink = new ScopedLifecycleSink(
      database,
      async () => userId,
      async (action, event) => {
        hooks.push({ actionId: action.id, agentId: event.agentId });
        return {};
      },
    );
    const lifecycle = new StableAgentLifecycle(sink);
    await sink.emit({ boundary: 'run', phase: 'before', operationId: runId, runId, planRevision: 0, agentId: parentId, projectId, userId });
    let childEngine = '';
    let childToolNames: string[] = [];
    let childEffects = 0;
    const runtime = {
      generateStream: (input: any) => {
        childEngine = input.model.id;
        return lifecycle.executeStream(
          {
            boundary: 'tool',
            operationId: input.childExecution.childId,
            runId: input.generationRunId,
            planRevision: 0,
            projectId,
            agentId: input.agent.id,
            parentRunId: runId,
            toolName: 'child_model',
            trigger: 'child',
          },
          (async function* () {
            const tools = await input.childExecution.buildTools();
            childToolNames = Object.keys(tools);
            const result = await tools.child_lookup.execute({});
            yield { type: 'text-delta', text: String(result) };
            return { text: String(result), streamParts: [], finishReason: 'stop' };
          })(),
        );
      },
    };
    const capabilities = {
      resolve: async (agentId: string) => ({ toolPermissions: agentId === parentId ? [advisorPermission, childPermission] : [childPermission], skills: [] }),
    };
    const toolBuilder = {
      buildToolSet: async (permissions: any[]) =>
        permissions.some((permission) => permission.kind === ToolCallPermissionKind.ADVISOR)
          ? {
              ask_advisor_research: {
                description: 'Ask Research',
                inputSchema: {
                  type: 'object',
                  properties: { question: { type: 'string', default: 'Qual versão?' } },
                  required: ['question'],
                  additionalProperties: false,
                },
              },
            }
          : {
              child_lookup: {
                inputSchema: {},
                execute: async () => {
                  childEffects += 1;
                  return 'NestJS 11';
                },
              },
            },
    };
    const moduleRef = {
      get: (token: unknown) => {
        if (token === AiContract) return runtime;
        if (token === MemoryContextContract) return { buildContext: async () => ({}) };
        if (token === KnowledgeContextContract) return { prepareContext: async () => ({ context: '', citations: [] }) };
        if (token === CognitiveContextSelectionContract)
          return { select: async (input: any) => ({ memoryContext: input.memoryContext, knowledge: input.knowledge }) };
        throw new Error('Unexpected child dependency');
      },
    };
    const advisor = new AdvisorExecutorAdapter(
      { info: () => {}, warn: () => {}, error: () => {} } as any,
      {
        getModelInstanceAsync: () => {
          throw new Error('child bypassed runtime');
        },
      } as any,
      toolBuilder as any,
      { queryToolInstructions: async () => '', querySkillInstructions: async () => '', queryMcpInstructions: async () => '' } as any,
      capabilities as any,
      { findAgentById: async (id: string) => (id === childId ? child : null) } as any,
      {} as any,
      undefined,
      moduleRef as any,
    );
    const requests: any[] = [];
    globalThis.fetch = (async (_url: string | URL | Request, options?: RequestInit) => {
      const request = JSON.parse(String(options?.body));
      requests.push(request);
      const question = Object.keys(request.questions)[0];
      const choice =
        requests.length === 1
          ? Object.keys(request.questions[question].criteria).find((id) => id.startsWith('tool:ask_advisor'))
          : requests.length === 2
            ? 'value:0'
            : Object.keys(request.questions[question].criteria).find((id) => id.startsWith('result:'));
      if (!choice) throw new Error(JSON.stringify({ count: requests.length, questions: request.questions, observations: request.state?.observations }));
      return Response.json({ answers: { [question]: { type: 'choice', choice } } });
    }) as typeof fetch;
    const chat = new SystemOneChatAdapter(capabilities as any, toolBuilder as any, advisor, {} as any);
    const stream = chat.run({
      agent: parent as any,
      model: parentModel as any,
      userSettings: { defaultTimeout: 5000 } as any,
      userPrompt: 'Qual versão?',
      systemPrompt: 'Use Research',
      projectId: projectId as any,
      conversationId: crypto.randomUUID() as any,
      generationRunId: runId as any,
    });
    const events: any[] = [];
    let next = await stream.next();
    while (!next.done) {
      events.push(next.value);
      next = await stream.next();
    }
    const parentCall = events.find((event) => event.type === 'tool-call');
    const parentResult = events.find((event) => event.type === 'tool-result');
    expect(parentResult.toolCallId).toBe(parentCall.toolCallId);
    expect(parentResult.output).toMatchObject({ text: 'NestJS 11', advisorId: childId });
    expect(next.value.providerMetadata.terminal).toEqual({ source: 'tool_result', toolCallId: parentCall.toolCallId });
    expect(childEngine).toBe(childModel.id);
    expect(childToolNames).toContain('child_lookup');
    expect(childEffects).toBe(1);
    // The child tool-boundary hook fires for the child agent; the parent hook never fires for the child.
    expect(hooks).toContainEqual({ actionId: childHookId, agentId: childId });
    expect(hooks).not.toContainEqual({ actionId: parentHookId, agentId: childId });
    // Boundary `model` was dropped: AiAdapter.generateStream no longer wraps model execution with the
    // lifecycle sink, so a bare model run emits no hook lifecycle events.
    const childAi = Object.assign(Object.create(AiAdapter.prototype), {
      moduleRef: { get: () => lifecycle },
      // biome-ignore lint/correctness/useYield: only the (now absent) model lifecycle wrapper is under test here.
      generateStreamInternal: async function* () {
        return { text: 'done', streamParts: [], finishReason: 'stop' };
      },
    }) as AiAdapter;
    const hooksBefore = hooks.filter((event) => event.actionId === childHookId).length;
    for (const childCallId of ['second-child', 'third-child']) {
      const childStream = childAi.generateStream({
        agent: child,
        model: childModel,
        generationRunId: runId,
        projectId,
        childExecution: { childId: childCallId },
      } as never);
      await childStream.next();
    }
    // No additional child-hook firings: the model boundary no longer emits lifecycle events.
    expect(hooks.filter((event) => event.actionId === childHookId)).toHaveLength(hooksBefore);
    expect(hooksBefore).toBe(1);
  });
});
