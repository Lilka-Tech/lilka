import { describe, expect, it } from 'bun:test';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { McpConnectionAdapter } from '@/server/lilka/mcps/outbound/adapters/mcp-connection.adapter';
import { ConversationCompactionService } from '@/server/lilka/messages/domain/services/conversation-compaction.service';
import { MidGenerationCompactionService } from '@/server/lilka/messages/domain/services/mid-generation-compaction.service';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';
import { PrepareConversationContextUseCase } from '@/server/lilka/messages/domain/use-cases/prepare-conversation-context.use-case';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { AdvisorExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/advisor-executor.adapter';
import { GitHubCopilotStreamAdapter } from '@/server/lilka/messages/outbound/adapters/github-copilot-stream.adapter';
import { SubagentExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/subagent-executor.adapter';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { ExecuteSkillCatalogScriptUseCase } from '@/server/lilka/skills/domain/use-cases/execute-skill-catalog-script.use-case';
import { ActivityMessageService } from '@/server/lilka/system-behaviors/application/services/activity-message.service';
import { LifecycleHookDispatcher } from '@/server/lilka/system-behaviors/application/services/lifecycle-hook-dispatcher.service';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { RunShellCommandUseCase } from '@/server/lilka/terminal/domain/use-cases/run-shell-command.use-case';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { TaskExecutionAdapter } from '@/server/lilka/triggers/outbound/adapters/task-execution.adapter';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { bindWithoutSystem2, isSystem2Forbidden, withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';

const logger = { info() {}, warn() {}, debug() {}, error() {} };
const closedAgent = { id: 'agent', executionStrategy: ExecutionStrategy.SYSTEM_1_ONLY };
function shell<T>(prototype: T, fields: Record<string, unknown> = {}): T {
  return Object.assign(Object.create(prototype), fields);
}

describe('System 1 Only orchestration boundaries (CRP-30/31/33/37)', () => {
  it('scopes the entire conversation generator and inherits a closed parent despite child configuration', async () => {
    const states: boolean[] = [];
    const service = shell(GenerateConversationStreamUseCase.prototype, {
      agentService: { queryAgentById: async () => closedAgent },
      async *executeForAgent() {
        states.push(isSystem2Forbidden());
        yield { type: 'text-delta', text: 'closed' };
        await Promise.resolve();
        states.push(isSystem2Forbidden());
        return 'done';
      },
    });
    const stream = service.execute({ agentId: 'agent', userPrompt: 'closed' } as never);
    expect(await stream.next()).toMatchObject({ done: false, value: { text: 'closed' } });
    expect(await stream.next()).toEqual({ done: true, value: 'done' });
    (service as any).agentService.queryAgentById = async () => ({ executionStrategy: ExecutionStrategy.SYSTEM_2_ONLY });
    const child = bindWithoutSystem2(service.execute({ agentId: 'child', userPrompt: 'child' } as never));
    await child.next();
    await child.next();
    expect(states).toEqual([true, true, true, true]);
    expect(isSystem2Forbidden()).toBe(false);
  });

  it('scopes task preparation/finalization without changing normal executions', async () => {
    let agent = closedAgent;
    const states: boolean[] = [];
    const service = shell(GenerateTaskStepMessageUseCase.prototype, {
      resolveStepContext: async () => ({ agentId: 'agent' }),
      agentService: { queryAgentById: async () => agent },
      async executeForAgent() {
        states.push(isSystem2Forbidden());
        await Promise.resolve();
        states.push(isSystem2Forbidden());
        return { messageId: 'm', output: 'closed' };
      },
    });
    expect(await service.execute({} as never)).toEqual({ messageId: 'm', output: 'closed' });
    agent = { ...closedAgent, executionStrategy: ExecutionStrategy.SYSTEM_2_ONLY };
    await service.execute({} as never);
    expect(states).toEqual([true, true, false, false]);
  });

  it('prevents ACP/Copilot and generative children before any dependency executes', async () => {
    const streams = [
      shell(AcpStreamAdapter.prototype).generateStream({ agent: closedAgent } as never),
      shell(GitHubCopilotStreamAdapter.prototype).stream({} as never),
      shell(SubagentExecutorAdapter.prototype).executeSubagentStream({ parentAgent: closedAgent } as never),
      shell(AdvisorExecutorAdapter.prototype).consultAdvisorStream({} as never),
    ];
    for (const stream of streams) await expect(withoutSystem2(() => stream.next())).rejects.toMatchObject({ code: 'SYSTEM_1_ONLY_UNSUPPORTED' });
  });

  it('rejects opaque and queued execution before effects even when invoked indirectly', async () => {
    const callbacks = [
      () => shell(CreateTaskUseCase.prototype).execute({} as never),
      () => shell(RunShellCommandUseCase.prototype).execute({ command: 'forbidden' }),
      () => shell(MidGenerationCompactionService.prototype).compact({} as never),
      () => shell(ExecuteSkillCatalogScriptUseCase.prototype).execute({} as never),
      () => shell(ExecuteTaskUseCase.prototype).execute('task'),
      () => shell(TaskExecutionAdapter.prototype).createAgentTask('child', 'input'),
      () => shell(TaskExecutionAdapter.prototype).createAgencyTask('agency', 'input'),
      () => shell(McpConnectionAdapter.prototype).callTool('mcp' as never, 'tool', {}),
      () => shell(BashAdapter.prototype).runBash('echo forbidden'),
      () => shell(BashAdapter.prototype).runBashWithArgs('echo', ['forbidden']),
      () => (shell(CustomToolRuntimeService.prototype) as any).executeEntity({}, {}),
    ];
    for (const callback of callbacks) await expect(withoutSystem2(callback)).rejects.toMatchObject({ code: 'SYSTEM_1_ONLY_UNSUPPORTED' });
    expect(() => withoutSystem2(() => shell(TaskExecutionAdapter.prototype).executeSafely('queued'))).toThrow('queued_task_dispatch');
  });

  it('does not force progressive discovery back to direct tools for a legacy closed invocation', async () => {
    let effects = 0;
    let customResolutions = 0;
    const definitions = new Map([
      [
        'closed_read',
        {
          name: 'closed_read',
          group: 'filesystem',
          description: 'Read known status',
          parametersSchema: { type: 'object', properties: {} },
          execute: async () => {
            effects++;
            return { status: 'ready' };
          },
        },
      ],
      ...['git_status', 'run_shell', 'run_js', 'execute_task', 'create_trigger', 'schedule_sleep', 'spawn_subagent'].map(
        (name) =>
          [
            name,
            {
              name,
              group: name === 'git_status' ? 'git' : name === 'run_js' ? 'code_mode' : 'workspace',
              description: name,
              parametersSchema: { type: 'object', properties: {} },
              execute: async () => {
                throw new Error('must not execute');
              },
            },
          ] as const,
      ),
    ]);
    const builder = new ToolSetBuilderAdapter(
      logger as never,
      new ToolSetBuilderService(logger as never),
      {
        build: (names: string[]) => ({
          search_tools: { execute: async () => names },
          execute_tool: {
            execute: async ({ name }: { name: string }) => definitions.get(name)?.execute?.({}),
          },
        }),
      } as never,
      { get: (name: string) => definitions.get(name) } as never,
      { getSchema: () => undefined, has: () => false } as never,
      {} as never,
      {} as never,
      undefined,
      {
        definition: () => {
          customResolutions++;
          throw new Error('no custom capability');
        },
      } as never,
    );
    const permissions = [...definitions.keys()].map((name) => ({ kind: 'tool', tool: { name, kind: 'builtin' } }));
    const all = [
      ...permissions,
      { kind: 'tool', tool: { name: 'opaque_custom', kind: 'custom' } },
      { kind: 'mcp', mcp: { name: 'remote' } },
      { mcp: { name: 'legacy-remote' } },
      { kind: 'advisor', advisorAgentId: 'child' },
    ];
    const tools = await withoutSystem2(() =>
      builder.buildToolSet(
        all as never,
        {
          toolUseMode: 'discovery',
          mcpUseMode: 'direct',
          toolExecutionMode: 'async',
          advisorBindings: { ask_advisor_child: { advisorAgentId: 'child', advisorName: 'child' } },
        } as never,
      ),
    );
    expect(Object.keys(tools)).toEqual([]);
    expect(effects).toBe(0);
    expect(customResolutions).toBe(0);
    expect(all).toHaveLength(definitions.size + 4);
  });

  it('suppresses automatic hooks and response triggers instead of queueing a generative task', async () => {
    let dispatches = 0;
    const hooks = shell(LifecycleHookDispatcher.prototype, {
      behaviorHooks: {},
      behaviors: {},
      executor: {},
      dispatchAsync: async () => {
        dispatches++;
      },
    });
    const triggers = shell(FireEventTriggerUseCase.prototype, {
      triggerRepository: {
        findByProjectAndType: async () => {
          dispatches++;
          return [];
        },
      },
    });
    await withoutSystem2(() => hooks.dispatchAndWait({ hookEvent: 'Stop', projectId: 'project' }));
    await withoutSystem2(() => triggers.execute({ type: 'conversation_end', projectId: 'project' } as never));
    expect(dispatches).toBe(0);
    await hooks.dispatchAndWait({ hookEvent: 'Stop', projectId: 'project' });
    await triggers.execute({ type: 'conversation_end', projectId: 'project' } as never);
    expect(dispatches).toBe(2);
  });

  it('does not resolve an agent or behavior model during manual closed context preparation', async () => {
    let providerCalls = 0;
    const compactInputs: any[] = [];
    const excluded: unknown[] = [];
    const history = ['old1', 'old2', 'latest1', 'latest2'].map((id) => ({ id }));
    const service = new PrepareConversationContextUseCase(
      {} as never,
      {
        findHistoryByConversationId: async () => history,
        markMessagesExcludedFromContext: async (ids: unknown) => {
          excluded.push(ids);
        },
      } as never,
      { findActive: async () => null } as never,
      {
        compact: async (input: unknown) => {
          compactInputs.push(input);
          return { id: 'checkpoint', summary: 'deterministic' };
        },
      } as never,
      {
        getModelInstanceAsync: async () => {
          providerCalls++;
          return {};
        },
      } as never,
      logger as never,
      { resolve: async () => ({ prompts: { modelId: 'override' } }) } as never,
      { findById: async () => ({ name: 'override' }) } as never,
    );
    const result = await withoutSystem2(() => service.compactNow({ conversationId: 'c', backend: 'model', model: { name: 'main' } } as never));
    expect(result).toMatchObject({ summary: 'deterministic' });
    expect(compactInputs[0].agentModel).toBeNull();
    expect(compactInputs[0].messages).toEqual(history.slice(0, 2));
    expect(excluded).toEqual([['old1', 'old2']]);
    expect(providerCalls).toBe(0);
  });

  it('persists a deterministic checkpoint without invoking a supplied generative model', async () => {
    let calls = 0;
    const records: any[] = [];
    const service = new ConversationCompactionService(
      { estimateMessagesTokens: () => 30, estimateTextTokens: () => 10 } as never,
      {
        append: async (record: unknown) => {
          records.push(record);
          return { id: 'checkpoint', ...(record as object) };
        },
      } as never,
      logger as never,
      {} as never,
    );
    const checkpoint = await withoutSystem2(() =>
      service.compact({
        conversationId: 'conversation',
        existingCheckpoint: null,
        messages: [{ id: 'm', role: 'user', content: 'Retain literal evidence.', createdAt: new Date('2026-01-01T00:00:00Z') }],
        agentModel: {
          doGenerate: () => {
            calls++;
            throw new Error('must not generate');
          },
        },
      } as never),
    );
    expect(checkpoint?.summary).toBe('Compacted conversation:\n### user 2026-01-01T00:00:00.000Z\nRetain literal evidence.');
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ reason: 'conversation-context-window-fallback', sourceReferences: ['message:m'], tokensBefore: 30, tokensAfter: 10 });
    expect(calls).toBe(0);
  });

  it('blocks independent status polling and final summaries for a closed Agent', async () => {
    const run = { id: 'run', agentId: 'agent', status: 'running', conversation: { projectId: 'project' } };
    let behaviorCalls = 0;
    const service = new ActivityMessageService(
      {
        getRepository: (entity: unknown) =>
          entity === AgentEntity ? { findOneBy: async () => closedAgent } : { findOne: async () => run, findOneBy: async () => run },
      } as never,
      {
        resolve: async () => {
          behaviorCalls++;
          throw new Error('no generated status');
        },
      } as never,
      {} as never,
    );
    expect(await service.generate('run')).toEqual({ text: null, runId: 'run' });
    expect(await service.summarizeCompleted({ runId: 'run', conversationId: 'c', projectId: 'project' })).toBeNull();
    expect(behaviorCalls).toBe(0);
  });

  it('keeps active closed status blocked if Agent settings are edited mid-run', async () => {
    const service = shell(ActivityMessageService.prototype);
    async function* source() {
      yield 'working';
      return 'done';
    }
    const stream = bindWithoutSystem2(source(), 'edited-run');
    await stream.next();
    expect(await service.generate('edited-run')).toEqual({ text: null, runId: 'edited-run' });
    expect(await service.summarizeCompleted({ runId: 'edited-run', conversationId: 'c', projectId: 'project' })).toBeNull();
    await stream.next();
    expect(isSystem2Forbidden()).toBe(false);
  });
});
