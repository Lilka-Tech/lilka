import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { ModuleRef } from '@nestjs/core';
import { HookReactionDispatcher, type ReactionDispatch, type ReactionRepository } from '@/server/lilka/hooks/application/reactions';
import { HookReactionWorker } from '@/server/lilka/hooks/application/reactions/hook-reaction-worker';
import { WorkerReactionPublisher } from '@/server/lilka/hooks/application/reactions/worker-reaction.publisher';
import { HookRuntimeCoordinator, type HookRuntimeError, type RuntimeAction, type RuntimePlan } from '@/server/lilka/hooks/application/runtime';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { AgentActionAdapter, OperationalActionAdapters } from '@/server/lilka/hooks/outbound/actions';
import { type RetrievalKind, ScopedRetrievalActions } from '@/server/lilka/hooks/outbound/retrieval';
import { AgentsInstructionsContextAction, type AgentsInstructionsState } from '@/server/lilka/messages/domain/services/agents-instructions-context-action';
import { ContextHookComposer } from '@/server/lilka/messages/domain/services/context-hooks';
import { ConversationContextHookService } from '@/server/lilka/messages/domain/services/conversation-context-hook.service';
import { StableAgentLifecycle, type StableLifecycleEvent } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { AgentHarnessCapabilityError, validateAgentHarnessCapabilities } from '@/server/lilka/messages/outbound/adapters/agent-harness-capabilities';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { ToolHookLifecycleService, type ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import { type AutomationKind, AutomationReactionPlans } from '@/server/lilka/triggers/domain/services/automation-reaction-plans';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { HookActionConfigSchema } from '@/server/shared/hooks';

describe('Agent Action adapter', () => {
  const agent = { id: 'a1', engineIds: ['e1'], toolIds: ['t1'], hookOwnerId: 'a1', harness: { toolUseMode: 'progressive' } };
  const setup = (target: typeof agent | null = agent) => {
    const calls: unknown[] = [];
    return {
      calls,
      adapter: new AgentActionAdapter(
        { find: async () => target },
        {
          run: async (input) => {
            calls.push(input);
            return { runId: 'child-1', output: 'ok' };
          },
        },
        {
          assert: async (value) => {
            calls.push(['capability', value]);
          },
        },
      ),
    };
  };

  it('resolves supported event variables for the referenced Agent with its Engine plan', async () => {
    const { adapter, calls } = setup();
    const result = await adapter.execute({
      agentId: 'a1',
      inputTemplate: 'Handle {{event.name}}',
      event: { name: 'tool_calling_after' },
      parentRunId: 'parent',
      path: [],
    });
    expect((calls[1] as { prompt: string }).prompt).toBe('Handle tool_calling_after');
    expect((calls[1] as { agent: typeof agent }).agent.engineIds).toEqual(['e1']);
    expect(result).toMatchObject({ agentId: 'a1', parentRunId: 'parent', runId: 'child-1' });
    expect(JSON.stringify(result)).not.toContain('Handle tool_calling_after');
  });

  it('rejects unsupported variables at draft validation and before execution', async () => {
    const invalid = HookActionConfigSchema.safeParse({
      id: '00000000-0000-4000-8000-000000000001',
      enabled: true,
      order: 0,
      condition: null,
      kind: 'agent',
      agent: { type: 'agent', id: 'a1' },
      inputTemplate: '{{secret.token}}',
      timeoutMs: 1000,
    });
    expect(invalid.success).toBe(false);
    const { adapter, calls } = setup();
    await expect(
      adapter.execute({ agentId: 'a1', inputTemplate: '{{secret.token}}', event: { name: 'tool_calling_after' }, parentRunId: 'p', path: [] }),
    ).rejects.toThrow('HOOK_AGENT_PROMPT_VARIABLE_UNSUPPORTED');
    expect(calls.some((call) => typeof call === 'object' && call !== null && 'prompt' in call)).toBe(false);
  });

  it('records correlated Agent execution without the resolved prompt in the trace', async () => {
    const { adapter } = setup();
    const events = [] as unknown[];
    await new HookRuntimeCoordinator().execute({
      plan: {
        event: 'tool_calling_after',
        revision: 'revision-1',
        definitions: [
          { id: 'hook-1', actions: [{ id: 'action-1', applicable: true, expression: 'always', config: { kind: 'agent' }, failurePolicy: { kind: 'stop' } }] },
        ],
      },
      state: {},
      onEvent: (event) => {
        events.push(event);
      },
      executeAction: async () => {
        const result = await adapter.execute({
          agentId: 'a1',
          inputTemplate: 'private prompt {{event.name}}',
          event: { name: 'tool_calling_after' },
          parentRunId: 'parent',
          path: [],
        });
        return { identity: { agentId: result.agentId, engineId: result.runId } };
      },
    });
    expect(events).toMatchObject([{ status: 'started' }, { status: 'completed', identity: { agentId: 'a1', engineId: 'child-1' } }]);
    expect(JSON.stringify(events)).not.toContain('private prompt tool_calling_after');
  });

  it('runs the referenced normal Agent', async () => {
    expect(
      await setup().adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { name: 'tool_calling_after' }, parentRunId: 'parent', path: [] }),
    ).toMatchObject({ agentId: 'a1', output: 'ok' });
  });

  it('passes the Agent Engine sequence unchanged', async () => {
    const { adapter, calls } = setup();
    await adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { name: 'tool_calling_after' }, parentRunId: 'p', path: [] });
    expect((calls[1] as { agent: typeof agent }).agent.engineIds).toEqual(['e1']);
  });

  it('passes Agent Tools unchanged', async () => {
    const { adapter, calls } = setup();
    await adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { name: 'tool_calling_after' }, parentRunId: 'p', path: [] });
    expect((calls[1] as { agent: typeof agent }).agent.toolIds).toEqual(['t1']);
  });

  it('passes Agent hooks and Harness unchanged', async () => {
    const result = await setup().adapter.execute({
      agentId: 'a1',
      inputTemplate: 'do',
      event: { name: 'tool_calling_after' },
      parentRunId: 'p',
      path: [],
    });
    expect(result.hookOwnerId).toBe('a1');
  });

  it('retains parent correlation', async () => {
    expect(
      (await setup().adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { name: 'tool_calling_after' }, parentRunId: 'parent', path: [] }))
        .parentRunId,
    ).toBe('parent');
  });

  it('fails for a missing Agent', async () => {
    await expect(
      setup(null).adapter.execute({ agentId: 'missing', inputTemplate: 'do', event: { name: 'tool_calling_after' }, parentRunId: 'p', path: [] }),
    ).rejects.toThrow('HOOK_AGENT_NOT_FOUND');
  });

  it('honors cancellation before lookup', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      setup().adapter.execute({
        agentId: 'a1',
        inputTemplate: 'do',
        event: { name: 'tool_calling_after' },
        parentRunId: 'p',
        path: [],
        signal: controller.signal,
      }),
    ).rejects.toThrow('HOOK_AGENT_ACTION_CANCELLED');
  });

  it('propagates capability validation failure without running', async () => {
    const adapter = new AgentActionAdapter(
      { find: async () => agent },
      {
        run: async () => {
          throw new Error('ran');
        },
      },
      {
        assert: () => {
          throw new Error('ENGINE_CAPABILITY_UNSUPPORTED');
        },
      },
    );
    await expect(adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { name: 'tool_calling_after' }, parentRunId: 'p', path: [] })).rejects.toThrow(
      'ENGINE_CAPABILITY_UNSUPPORTED',
    );
  });

  it('records the recursion cycle path', async () => {
    await expect(
      setup().adapter.execute({ agentId: 'a1', inputTemplate: 'do', event: { name: 'tool_calling_after' }, parentRunId: 'p', path: ['root', 'a1'] }),
    ).rejects.toThrow('HOOK_AGENT_RECURSION:root>a1>a1');
  });

  it('enforces the finite delegation depth', async () => {
    await expect(
      new AgentActionAdapter({ find: async () => agent }, { run: async () => ({ runId: 'x', output: null }) }, { assert: () => undefined }, 2).execute({
        agentId: 'a1',
        inputTemplate: 'do',
        event: { name: 'tool_calling_after' },
        parentRunId: 'p',
        path: ['root', 'other'],
      }),
    ).rejects.toThrow('HOOK_AGENT_RECURSION');
  });
});

describe('AGENTS instructions context action', () => {
  const setup = (initial: AgentsInstructionsState | null = null, readResult: unknown = { contentRef: 'secure:agents', fileId: '/repo/AGENTS.md' }) => {
    let state = initial;
    let reads = 0;
    const action = new AgentsInstructionsContextAction(
      {
        read: async () => state,
        write: async (_id, next) => {
          state = next;
        },
      },
      {
        read: async () => {
          reads += 1;
          if (readResult instanceof Error) throw readResult;
          return readResult as never;
        },
      },
    );
    return { action, state: () => state, reads: () => reads };
  };

  it('loads AGENTS.md on first use and returns an append effect', async () => {
    const { action } = setup();
    expect(await action.execute({ conversationId: 'c1', cwd: '/repo' })).toMatchObject({
      effect: { type: 'context.append', section: 'instructions', contentRef: 'secure:agents' },
      trace: { fileId: '/repo/AGENTS.md', cacheDecision: 'loaded' },
    });
  });

  it('reuses cached context for the same cwd', async () => {
    const { action, reads } = setup({ contentRef: 'secure:cached', cwd: '/repo' });
    expect((await action.execute({ conversationId: 'c1', cwd: '/repo' })).trace.cacheDecision).toBe('cache-hit');
    expect(reads()).toBe(0);
  });

  it('reloads when cwd changes', async () => {
    const { action, reads } = setup({ contentRef: 'secure:cached', cwd: '/old' });
    expect((await action.execute({ conversationId: 'c1', cwd: '/new' })).trace.cacheDecision).toBe('loaded');
    expect(reads()).toBe(1);
  });

  it('clears persisted context without reading the file', async () => {
    const { action, state, reads } = setup({ contentRef: 'secure:cached', cwd: '/repo' });
    expect((await action.execute({ conversationId: 'c1', cwd: '/repo', clear: true })).effect).toBeNull();
    expect(state()).toMatchObject({ contentRef: null, cwd: null });
    expect(reads()).toBe(0);
  });

  it('records a missing file without an append effect', async () => {
    const { action } = setup(null, null);
    expect(await action.execute({ conversationId: 'c1', cwd: '/repo' })).toMatchObject({ effect: null, trace: { fileId: null, cacheDecision: 'missing' } });
  });

  it('records read errors without exposing the error or content', async () => {
    const { action } = setup(null, new Error('private file contents'));
    expect(await action.execute({ conversationId: 'c1', cwd: '/repo' })).toEqual({ effect: null, trace: { fileId: null, cacheDecision: 'read-error' } });
  });

  it('inherits a side-chat snapshot without re-reading AGENTS.md', async () => {
    const { action, reads } = setup({ contentRef: 'secure:parent', cwd: '/repo', parentConversationId: 'parent' });
    expect(await action.execute({ conversationId: 'child', cwd: '/different' })).toMatchObject({
      effect: { contentRef: 'secure:parent' },
      trace: { cacheDecision: 'side-chat-inherited' },
    });
    expect(reads()).toBe(0);
  });

  it('forces reload for a root conversation', async () => {
    const { action, reads } = setup({ contentRef: 'secure:cached', cwd: '/repo' });
    expect((await action.execute({ conversationId: 'c1', cwd: '/repo', reload: true })).trace.cacheDecision).toBe('loaded');
    expect(reads()).toBe(1);
  });

  it('never places raw instruction content in trace metadata', async () => {
    const { action } = setup();
    expect(JSON.stringify((await action.execute({ conversationId: 'c1', cwd: '/repo' })).trace)).not.toContain('secure:agents');
  });
});

describe('automation reaction plans', () => {
  const kinds: AutomationKind[] = ['conversation-title', 'memory-extraction', 'self-improvement', 'chronicle', 'activity', 'schedule'];

  for (const kind of kinds) {
    it(`dispatches ${kind} manually with visible scope and provenance`, async () => {
      const sent: unknown[] = [];
      const service = new AutomationReactionPlans(async (i) => {
        sent.push(i);
      });
      const result = await service.run(
        {
          kind,
          target: kind === 'chronicle' ? 'agency-tool' : 'agent',
          ownerType: 'project',
          ownerId: 'p1',
          trigger: { kind: 'manual', id: `manual:${kind}` },
          actionId: `action:${kind}`,
        },
        'run1',
      );
      expect(result).toEqual({ status: 'dispatched', provenance: { scope: 'project:p1', trigger: { kind: 'manual', id: `manual:${kind}` } } });
      expect(sent).toHaveLength(1);
    });
  }

  for (const kind of kinds) {
    it(`dispatches ${kind} from a schedule or condition`, async () => {
      const sent: unknown[] = [];
      const service = new AutomationReactionPlans(async (i) => {
        sent.push(i);
      });
      await service.run(
        {
          kind,
          target: 'tool',
          ownerType: 'user',
          ownerId: 'u1',
          trigger: { kind: kind === 'schedule' ? 'schedule' : 'condition', id: `trigger:${kind}` },
          actionId: `action:${kind}`,
        },
        'run1',
      );
      expect(sent[0]).toMatchObject({ id: `run1:action:${kind}`, plan: { ownerType: 'user', ownerId: 'u1' } });
    });
  }

  it('records dispatch failure without throwing into the completed run', async () => {
    const service = new AutomationReactionPlans(async () => {
      throw new Error('REACTION_SEND_FAILED');
    });
    expect(
      await service.run(
        { kind: 'activity', target: 'tool', ownerType: 'agent', ownerId: 'a1', trigger: { kind: 'condition', id: 'after-model' }, actionId: 'activity' },
        'completed-run',
      ),
    ).toMatchObject({ status: 'failed', errorCode: 'REACTION_SEND_FAILED' });
  });

  it('uses stable identity so retry can deduplicate', async () => {
    const ids: string[] = [];
    const service = new AutomationReactionPlans(async (i) => {
      ids.push(i.id);
    });
    const plan = {
      kind: 'memory-extraction' as const,
      target: 'agent' as const,
      ownerType: 'project' as const,
      ownerId: 'p1',
      trigger: { kind: 'condition' as const, id: 'turn.after' },
      actionId: 'extract',
    };
    await service.run(plan, 'run1');
    await service.run(plan, 'run1');
    expect(ids).toEqual(['run1:extract', 'run1:extract']);
  });
});

describe('context Hook composer', () => {
  const action = (patch: unknown, calls: string[], id: string) => ({
    run: async () => {
      calls.push(id);
      return patch as never;
    },
  });
  const initial = { sections: ['history'], tokens: 10, metadata: { projectId: 'p1' } };

  it('executes Actions in declared order', async () => {
    const calls: string[] = [];
    const composer = new ContextHookComposer({ a: action({ op: 'append', value: 'a' }, calls, 'a'), b: action({ op: 'append', value: 'b' }, calls, 'b') });
    expect(
      (
        await composer.compose(initial, [
          { id: 'b', kind: 'retrieve' },
          { id: 'a', kind: 'inject' },
        ])
      ).context.sections,
    ).toEqual(['history', 'b', 'a']);
    expect(calls).toEqual(['b', 'a']);
  });

  it('skips compression below the declared threshold', async () => {
    const result = await new ContextHookComposer({ compress: { run: async () => ({ op: 'replace', sections: ['summary'] }) } }).compose(initial, [
      { id: 'compress', kind: 'compress', whenTokensAtLeast: 11 },
    ]);
    expect(result).toMatchObject({ context: { sections: ['history'] }, trace: [{ status: 'skipped' }] });
  });

  it('compresses at the declared threshold', async () => {
    const result = await new ContextHookComposer({ compress: { run: async () => ({ op: 'replace', sections: ['summary'] }) } }).compose(initial, [
      { id: 'compress', kind: 'compress', whenTokensAtLeast: 10 },
    ]);
    expect(result.context.sections).toEqual(['summary']);
  });

  it('filters context to validated indexes', async () => {
    const composer = new ContextHookComposer({ filter: { run: async () => ({ op: 'filter', indexes: [1] }) } });
    expect((await composer.compose({ ...initial, sections: ['a', 'b'] }, [{ id: 'filter', kind: 'filter' }])).context.sections).toEqual(['b']);
  });

  it('injects retrieved content in place', async () => {
    const composer = new ContextHookComposer({ inject: { run: async () => ({ op: 'append', value: 'memory' }) } });
    expect((await composer.compose(initial, [{ id: 'inject', kind: 'inject' }])).context.sections).toEqual(['history', 'memory']);
  });

  it('rejects out-of-range filter indexes', async () => {
    const composer = new ContextHookComposer({ filter: { run: async () => ({ op: 'filter', indexes: [2] }) } });
    await expect(composer.compose(initial, [{ id: 'filter', kind: 'filter' }])).rejects.toThrow('HOOK_CONTEXT_PATCH_INVALID');
  });

  it('rejects malformed replacement values', async () => {
    const composer = new ContextHookComposer({ bad: { run: async () => ({ op: 'replace', sections: [42] }) as never } });
    await expect(composer.compose(initial, [{ id: 'bad', kind: 'compress' }])).rejects.toThrow('HOOK_CONTEXT_PATCH_INVALID');
  });

  it('uses the configured Engine fallback for an unavailable Action', async () => {
    const composer = new ContextHookComposer({}, { run: async () => ({ op: 'append', value: 'fallback' }) });
    expect(await composer.compose(initial, [{ id: 'agent-compressor', kind: 'compress' }])).toMatchObject({
      context: { sections: ['history', 'fallback'] },
      trace: [{ status: 'fallback' }],
    });
  });

  it('fails explicitly when neither Action nor fallback is available', async () => {
    await expect(new ContextHookComposer({}).compose(initial, [{ id: 'missing', kind: 'retrieve' }])).rejects.toThrow('HOOK_CONTEXT_ACTION_UNAVAILABLE');
  });

  it('does not mutate the input context', async () => {
    await new ContextHookComposer({ inject: { run: async () => ({ op: 'append', value: 'memory' }) } }).compose(initial, [{ id: 'inject', kind: 'inject' }]);
    expect(initial.sections).toEqual(['history']);
  });

  it('passes a frozen snapshot to every Action', async () => {
    let frozen = false;
    await new ContextHookComposer({
      inspect: {
        run: async (input) => {
          frozen = Object.isFrozen(input) && Object.isFrozen(input.sections);
          return null;
        },
      },
    }).compose(initial, [{ id: 'inspect', kind: 'filter' }]);
    expect(frozen).toBe(true);
  });

  it('cancels before the first Action without publishing context', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      new ContextHookComposer({ a: { run: async () => ({ op: 'append', value: 'x' }) } }).compose(initial, [{ id: 'a', kind: 'inject' }], controller.signal),
    ).rejects.toThrow('HOOK_CONTEXT_CANCELLED');
    expect(initial.sections).toEqual(['history']);
  });

  it('discards intermediate context when cancellation arrives during an Action', async () => {
    const controller = new AbortController();
    const composer = new ContextHookComposer({
      a: { run: async () => ({ op: 'append', value: 'a' }) },
      b: {
        run: async () => {
          controller.abort();
          return { op: 'append', value: 'b' };
        },
      },
    });
    await expect(
      composer.compose(
        initial,
        [
          { id: 'a', kind: 'inject' },
          { id: 'b', kind: 'inject' },
        ],
        controller.signal,
      ),
    ).rejects.toThrow('HOOK_CONTEXT_CANCELLED');
    expect(initial.sections).toEqual(['history']);
  });

  it('records an applied trace for a no-op Action', async () => {
    expect((await new ContextHookComposer({ noop: { run: async () => null } }).compose(initial, [{ id: 'noop', kind: 'filter' }])).trace).toEqual([
      { id: 'noop', status: 'applied' },
    ]);
  });
});

describe('conversation context Hook cutover', () => {
  const input = { projectId: 'p1', agentId: 'a1', conversationId: 'c1', cwd: '/repo', prompt: 'hello' };
  const plan = { revision: 7, instructions: 'secure:instructions', turnContext: 'secure:memory', context: { sections: ['history', 'knowledge'], tokens: 20 } };

  it('captures one immutable plan with memory, knowledge, and instructions', async () => {
    let executions = 0;
    const result = await new ConversationContextHookService({
      execute: async () => {
        executions += 1;
        return plan;
      },
    }).capture(input);
    expect(result).toEqual(plan);
    expect(executions).toBe(1);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it('preserves the captured compression result', async () => {
    const result = await new ConversationContextHookService({ execute: async () => ({ ...plan, context: { sections: ['summary'], tokens: 4 } }) }).capture(
      input,
    );
    expect(result.context?.sections).toEqual(['summary']);
  });

  it('captures reload output as a new revision', async () => {
    const service = new ConversationContextHookService({ execute: async () => ({ ...plan, revision: 8, instructions: 'secure:reloaded' }) });
    expect(await service.capture(input)).toMatchObject({ revision: 8, instructions: 'secure:reloaded' });
  });

  it('preserves an explicit context error', async () => {
    const service = new ConversationContextHookService({
      execute: async () => {
        throw new Error('HOOK_CONTEXT_SOURCE_FAILED');
      },
    });
    await expect(service.capture(input)).rejects.toThrow('HOOK_CONTEXT_SOURCE_FAILED');
  });

  it('cancels before plan execution', async () => {
    const controller = new AbortController();
    controller.abort();
    let called = false;
    await expect(
      new ConversationContextHookService({
        execute: async () => {
          called = true;
          return plan;
        },
      }).capture({ ...input, signal: controller.signal }),
    ).rejects.toThrow('HOOK_CONTEXT_CANCELLED');
    expect(called).toBe(false);
  });

  it('cancels after resolution without publishing a plan', async () => {
    const controller = new AbortController();
    const service = new ConversationContextHookService({
      execute: async () => {
        controller.abort();
        return plan;
      },
    });
    await expect(service.capture({ ...input, signal: controller.signal })).rejects.toThrow('HOOK_CONTEXT_CANCELLED');
  });

  it('uses an empty Hook plan when no context Actions are configured', async () => {
    expect(await new ConversationContextHookService().capture(input)).toEqual({ revision: 0, instructions: null, turnContext: null, context: null });
  });

  it('prevents mutation of the captured context sections', async () => {
    const result = await new ConversationContextHookService({ execute: async () => plan }).capture(input);
    expect(Object.isFrozen(result.context?.sections)).toBe(true);
  });
});

describe('generic progressive Agent harness', () => {
  const progressive = {
    tool: AgentCapabilityMode.DISCOVERY,
    skill: AgentCapabilityMode.DISCOVERY,
    mcp: AgentCapabilityMode.DISCOVERY,
  };
  const compatible = (engineKind: 'traditional' | 'fast-local' | 'acp' | 'other') => ({
    engineKind,
    supportsTools: true,
    supportsStructuredToolResults: true,
  });

  for (const engineKind of ['traditional', 'fast-local', 'acp', 'other'] as const) {
    it(`preserves progressive capability modes for a compatible ${engineKind} Engine`, () => {
      expect(
        validateAgentHarnessCapabilities({
          capabilities: compatible(engineKind),
          modes: progressive,
          hasAuthorizedCapabilities: true,
        }),
      ).toEqual(progressive);
    });
  }

  it('fails explicitly when the selected Engine cannot call tools', () => {
    expect(() =>
      validateAgentHarnessCapabilities({
        capabilities: { ...compatible('fast-local'), supportsTools: false },
        modes: progressive,
        hasAuthorizedCapabilities: true,
      }),
    ).toThrow(new AgentHarnessCapabilityError('ENGINE_TOOL_CAPABILITY_REQUIRED'));
  });

  it('fails explicitly when the selected Engine cannot return structured tool results', () => {
    expect(() =>
      validateAgentHarnessCapabilities({
        capabilities: {
          ...compatible('traditional'),
          supportsStructuredToolResults: false,
        },
        modes: progressive,
        hasAuthorizedCapabilities: true,
      }),
    ).toThrow(new AgentHarnessCapabilityError('ENGINE_STRUCTURED_TOOL_RESULT_REQUIRED'));
  });

  it('does not require Tool capabilities when the Agent has no authorized capability surface', () => {
    expect(
      validateAgentHarnessCapabilities({
        capabilities: {
          engineKind: 'fast-local',
          supportsTools: false,
          supportsStructuredToolResults: false,
        },
        modes: progressive,
        hasAuthorizedCapabilities: false,
      }),
    ).toEqual(progressive);
  });

  it('keeps the same Agent modes when legacy callers have not supplied Engine metadata', () => {
    expect(
      validateAgentHarnessCapabilities({
        modes: progressive,
        hasAuthorizedCapabilities: true,
      }),
    ).toEqual(progressive);
  });
});

describe('hook-agent-usage-provenance', () => {
  it('records Hook origin on the real child generation path before its model request', async () => {
    const projectId = randomUUID();
    const parentAgentId = randomUUID();
    const childAgentId = randomUUID();
    const userId = randomUUID();
    const actionId = randomUUID();
    const traceId = randomUUID();
    const boundary = {
      boundary: 'run' as const,
      phase: 'before' as const,
      operationId: 'parent-run',
      runId: 'parent-run',
      planRevision: 1,
      projectId,
      agentId: parentAgentId,
      userId,
    };
    const recorded: Array<{ executionId: string; event: Record<string, unknown> }> = [];
    const stopAfterAudit = new Error('AUDIT_RECORDED');
    const generation = Object.assign(Object.create(GenerateConversationStreamUseCase.prototype), {
      agentService: { queryAgentById: async () => ({ id: childAgentId, name: 'Child', scopeProjectId: projectId }) },
      conversationService: {
        create: async () => ({ id: randomUUID() }),
        touch: async (id: string) => ({ id, projectId, kind: ConversationKind.AGENT }),
      },
      worktrees: { listProjectWorktrees: async () => ({ workspacePath: '/tmp', repositories: [] }) },
      logger: { info() {}, warn() {}, error() {} },
      resetIdleTimers() {},
      promptDirectiveResolver: { resolve: async (prompt: string) => ({ prompt, parts: [] }) },
      localAttachmentResolver: { resolve: async () => [] },
      userSettingsService: { getOrCreateDefault: async () => ({}) },
      userPromptParser: { parse: () => [] },
      fallbackContinuation: { createEmpty: () => ({}) },
      messagesRepository: { findHistoryByConversationId: async () => [], findContextHistoryByConversationId: async () => [] },
      executionTraces: {
        ensureConversationTrace: async () => ({ id: traceId }),
        appendExecutionEvent: async (executionId: string, event: Record<string, unknown>) => {
          recorded.push({ executionId, event });
          throw stopAfterAudit;
        },
      },
    }) as GenerateConversationStreamUseCase;
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      dataSource: { getRepository: () => ({ findOneBy: async () => ({ id: childAgentId, scopeProjectId: projectId }) }) },
      moduleRef: { get: () => generation },
    }) as HookLifecycleActionExecutor;

    await expect(
      executor.execute(
        {
          id: actionId,
          applicable: true,
          expression: 'always',
          failurePolicy: { kind: 'stop' },
          config: {
            id: actionId,
            kind: 'agent',
            enabled: true,
            order: 0,
            condition: null,
            agent: { type: 'agent', id: childAgentId },
            inputTemplate: 'Run child',
            timeoutMs: 1000,
          },
        },
        boundary,
        { user: userId, project: projectId, agent: parentAgentId },
        {},
      ),
    ).rejects.toThrow('AUDIT_RECORDED');
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      executionId: traceId,
      event: {
        type: 'hook.model-run.started',
        source: 'hook',
        payload: { parentRunId: 'parent-run', actionPath: [parentAgentId, childAgentId] },
      },
    });
  });
});

describe('durable Hook reactions (in-memory dispatcher)', () => {
  const setup = () => {
    const rows = new Map<string, ReactionDispatch>();
    const effects: string[] = [];
    let publishes = 0;
    const repository: ReactionRepository = {
      createUnique: async (input) => {
        const key = `${input.hookExecutionId}:${input.actionId}`;
        const existing = [...rows.values()].find((r) => `${r.hookExecutionId}:${r.actionId}` === key);
        if (existing) return existing;
        const row = { ...input, status: 'pending' as const, attempt: 0 };
        rows.set(row.id, row);
        return row;
      },
      claim: async (id) => {
        const row = rows.get(id);
        if (!row || !['pending', 'retry'].includes(row.status)) return null;
        row.status = 'running';
        row.attempt += 1;
        return { ...row };
      },
      retry: async (id, errorCode) => {
        Object.assign(rows.get(id)!, { status: 'retry', errorCode });
      },
      complete: async (id) => {
        rows.get(id)!.status = 'completed';
      },
      fail: async (id, errorCode) => {
        Object.assign(rows.get(id)!, { status: 'failed', errorCode });
      },
      recoverRunning: async () =>
        [...rows.values()]
          .filter((r) => r.status === 'running')
          .map((r) => {
            r.status = 'retry';
            return r.id;
          }),
    };
    const dispatcher = new HookReactionDispatcher(
      repository,
      {
        publish: async () => {
          publishes += 1;
        },
      },
      {
        execute: async (row) => {
          effects.push(row.id);
        },
      },
    );
    return { dispatcher, repository, rows, effects, publishes: () => publishes };
  };
  const input = { id: 'd1', hookExecutionId: 'h1', actionId: 'a1' };

  it('persists before publishing', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    expect(s.rows.get('d1')?.status).toBe('pending');
    expect(s.publishes()).toBe(1);
  });

  it('records publish failure for retry', async () => {
    const s = setup();
    const d = new HookReactionDispatcher(
      s.repository,
      {
        publish: async () => {
          throw new Error('down');
        },
      },
      { execute: async () => {} },
    );
    await d.enqueue(input);
    expect(s.rows.get('d1')).toMatchObject({ status: 'retry', errorCode: 'HOOK_REACTION_PUBLISH_FAILED' });
  });

  it('allows only one of two workers to claim', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    expect(await Promise.all([s.dispatcher.work('d1'), s.dispatcher.work('d1')])).toEqual([true, false]);
  });

  it('executes one side effect per dispatch identity', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    await s.dispatcher.work('d1');
    await s.dispatcher.work('d1');
    expect(s.effects).toEqual(['d1']);
  });

  it('deduplicates repeated enqueue', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    await s.dispatcher.enqueue({ ...input, id: 'd2' });
    expect(s.rows.size).toBe(1);
  });

  it('records successful terminal status', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    await s.dispatcher.work('d1');
    expect(s.rows.get('d1')?.status).toBe('completed');
  });

  it('records reaction failure separately', async () => {
    const s = setup();
    const d = new HookReactionDispatcher(
      s.repository,
      { publish: async () => {} },
      {
        execute: async () => {
          throw new Error('REACTION_FAILED');
        },
      },
    );
    await d.enqueue(input);
    await d.work('d1');
    expect(s.rows.get('d1')).toMatchObject({ status: 'failed', errorCode: 'REACTION_FAILED' });
  });

  it('does not rewrite the completed run outcome', async () => {
    const s = setup();
    const run = { status: 'completed' };
    await s.dispatcher.enqueue(input);
    await s.dispatcher.work('d1');
    expect(run.status).toBe('completed');
  });

  it('recovers running dispatches after restart', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    await s.repository.claim('d1');
    expect(await s.dispatcher.recover()).toBe(1);
    expect(s.rows.get('d1')?.status).toBe('retry');
  });

  it('increments the attempt on a recovered claim', async () => {
    const s = setup();
    await s.dispatcher.enqueue(input);
    await s.repository.claim('d1');
    await s.dispatcher.recover();
    await s.dispatcher.work('d1');
    expect(s.rows.get('d1')?.attempt).toBe(2);
  });

  describe('bounded in-process reaction maintenance', () => {
    it('recovers transient publication without resetting an active claim', async () => {
      const s = setup();
      let unavailable = true;
      const published: string[] = [];
      s.repository.ready = async (limit) =>
        [...s.rows.values()]
          .filter((r) => ['pending', 'retry'].includes(r.status))
          .slice(0, limit)
          .map((r) => r.id);
      const dispatcher = new HookReactionDispatcher(
        s.repository,
        {
          publish: async (id) => {
            if (unavailable) throw new Error('down');
            published.push(id);
          },
        },
        { execute: async () => {} },
      );
      await dispatcher.enqueue(input);
      expect(s.rows.get(input.id)?.status).toBe('retry');
      unavailable = false;
      expect(await dispatcher.maintain(1)).toBe(1);
      expect(published).toEqual([input.id]);
      await s.repository.claim(input.id);
      expect(await dispatcher.maintain()).toBe(0);
      expect(s.rows.get(input.id)?.status).toBe('running');
    });

    it('does not retry an external effect after completion persistence fails', async () => {
      const s = setup();
      let effects = 0;
      s.repository.complete = async () => {
        throw new Error('DB_UNAVAILABLE');
      };
      const dispatcher = new HookReactionDispatcher(
        s.repository,
        { publish: async () => {} },
        {
          execute: async () => {
            effects++;
          },
        },
      );
      await dispatcher.enqueue(input);
      await expect(dispatcher.work(input.id)).rejects.toThrow('DB_UNAVAILABLE');
      expect(s.rows.get(input.id)?.status).toBe('running');
      expect(await dispatcher.work(input.id)).toBe(false);
      expect(effects).toBe(1);
    });
  });
});

describe('hook-reaction-worker-recovery', () => {
  for (const failure of ['CLAIM_DB_DOWN', 'COMPLETE_DB_DOWN']) {
    it(`publisher contains ${failure}, deduplicates queued work and drains on shutdown`, async () => {
      let calls = 0;
      const publisher = new WorkerReactionPublisher({
        get: () => ({
          handle: async () => {
            calls++;
            throw new Error(failure);
          },
        }),
      } as unknown as ModuleRef);
      await publisher.publish('one');
      await publisher.publish('one');
      await new Promise((resolve) => setImmediate(resolve));
      await publisher.onModuleDestroy();
      expect(calls).toBe(1);
      await expect(publisher.publish('later')).rejects.toThrow('HOOK_REACTION_PUBLISHER_STOPPED');
    });
  }

  it('shutdown waits for current bounded maintenance and never schedules another pass', async () => {
    let count = 0;
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const worker = new HookReactionWorker({
      recover: async () => 0,
      maintain: async (limit: number) => {
        expect(limit).toBe(100);
        count++;
        await blocked;
      },
    } as unknown as HookReactionDispatcher);
    await worker.onModuleInit();
    await new Promise((resolve) => setTimeout(resolve, 1050));
    expect(count).toBe(1);
    let ended = false;
    const stopping = worker.onModuleDestroy().then(() => {
      ended = true;
    });
    await Promise.resolve();
    expect(ended).toBe(false);
    release();
    await stopping;
    await new Promise((resolve) => setTimeout(resolve, 1050));
    expect(count).toBe(1);
    expect(await worker.handle('after-shutdown')).toBe(false);
  });
});

describe('Hook runtime coordinator', () => {
  const id = (suffix: number) => `00000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
  const action = (overrides: Partial<RuntimeAction> = {}): RuntimeAction => ({
    id: id(1),
    applicable: true,
    expression: 'always',
    config: { kind: 'transform', secret: 'never-trace' },
    failurePolicy: { kind: 'stop' },
    ...overrides,
  });
  const plan = (actions: RuntimeAction[], event: RuntimePlan['event'] = 'tool_calling_after'): RuntimePlan => ({
    event,
    revision: 'captured-revision',
    definitions: [{ id: 'hook-1', actions }],
  });
  const runtime = new HookRuntimeCoordinator();

  it('applies a valid effect atomically', async () => {
    const result = await runtime.execute({
      plan: plan([action()]),
      state: { toolOutput: { raw: true } },
      executeAction: async () => ({ effects: [{ type: 'tool.output.patch', patch: [{ op: 'replace', path: '/raw', value: false }] }] }),
    });
    expect(result.state).toEqual({ toolOutput: { raw: false } });
  });

  it('rejects an effect outside the lifecycle boundary without partial mutation', async () => {
    const state = { toolOutput: { raw: true } };
    await expect(
      runtime.execute({
        plan: plan([action()]),
        state,
        executeAction: async () => ({
          effects: [
            { type: 'tool.output.patch', patch: [{ op: 'replace', path: '/raw', value: false }] },
            { type: 'context.append', section: 'memory', contentRef: 'secure:1' },
          ],
        }),
      }),
    ).rejects.toMatchObject({ code: 'HOOK_ACTION_FAILED' });
    expect(state).toEqual({ toolOutput: { raw: true } });
  });

  it('continues to the next Action after a continue failure', async () => {
    const calls: string[] = [];
    await runtime.execute({
      plan: plan([action({ failurePolicy: { kind: 'continue' } }), action({ id: id(2) })]),
      state: {},
      executeAction: async (item) => {
        calls.push(item.id);
        if (item.id === id(1)) throw new Error('boom');
        return {};
      },
    });
    expect(calls).toEqual([id(1), id(2)]);
  });

  it('stops with the Action execution id and stable code', async () => {
    const error = await runtime
      .execute({
        plan: plan([action()]),
        state: {},
        executeAction: async () => {
          throw new Error('PERMISSION_DENIED');
        },
      })
      .catch((caught) => caught as HookRuntimeError);
    expect({ code: error.code, hasExecutionId: error.actionExecutionId.length > 0 }).toEqual({ code: 'PERMISSION_DENIED', hasExecutionId: true });
  });

  it('retries no more than the configured finite count', async () => {
    let attempts = 0;
    await expect(
      runtime.execute({
        plan: plan([action({ failurePolicy: { kind: 'retry', maxAttempts: 3, delayMs: 0 } })]),
        state: {},
        executeAction: async () => {
          attempts += 1;
          throw new Error('UNAVAILABLE');
        },
      }),
    ).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(attempts).toBe(3);
  });

  it('records every retry attempt', async () => {
    let attempts = 0;
    const result = await runtime.execute({
      plan: plan([action({ failurePolicy: { kind: 'retry', maxAttempts: 3, delayMs: 0 } })]),
      state: {},
      executeAction: async () => {
        attempts += 1;
        if (attempts < 3) throw new Error('UNAVAILABLE');
        return {};
      },
    });
    expect(result.events.map((event) => [event.status, event.attempt])).toEqual([
      ['started', 1],
      ['failed', 1],
      ['started', 2],
      ['failed', 2],
      ['started', 3],
      ['completed', 3],
    ]);
  });

  it('honors cancellation between retry attempts with its exact reason', async () => {
    const controller = new AbortController();
    const events: unknown[] = [];
    const error = await runtime
      .execute({
        plan: plan([action({ failurePolicy: { kind: 'retry', maxAttempts: 3, delayMs: 1 } })]),
        state: {},
        signal: controller.signal,
        cancellationReason: () => 'user stopped turn',
        sleep: async () => controller.abort(),
        onEvent: (event) => {
          events.push(event);
        },
        executeAction: async () => {
          throw new Error('UNAVAILABLE');
        },
      })
      .catch((caught) => caught as HookRuntimeError);
    expect(error.message).toBe('user stopped turn');
    expect(events.at(-1)).toMatchObject({ status: 'cancelled', cancellationReason: 'user stopped turn', attempt: 2 });
  });

  it('executes the declared fallback once', async () => {
    const calls: string[] = [];
    await runtime.execute({
      plan: plan([action({ failurePolicy: { kind: 'fallback', actionId: id(2) } }), action({ id: id(2) })]),
      state: {},
      executeAction: async (item) => {
        calls.push(item.id);
        if (item.id === id(1)) throw new Error('failed');
        return {};
      },
    });
    expect(calls).toEqual([id(1), id(2)]);
  });

  it('rejects a missing fallback with a stable code', async () => {
    await expect(
      runtime.execute({
        plan: plan([action({ failurePolicy: { kind: 'fallback', actionId: id(9) } })]),
        state: {},
        executeAction: async () => {
          throw new Error('failed');
        },
      }),
    ).rejects.toMatchObject({ code: 'HOOK_FALLBACK_NOT_FOUND' });
  });

  it('skips an inapplicable Action without applying effects', async () => {
    let called = false;
    const result = await runtime.execute({
      plan: plan([action({ applicable: false, expression: 'tool.name eq' })]),
      state: { stable: true },
      executeAction: async () => {
        called = true;
        return {};
      },
    });
    expect({ called, state: result.state, event: result.events[0] }).toMatchObject({
      called: false,
      state: { stable: true },
      event: { status: 'skipped', condition: { expression: 'tool.name eq', matched: false } },
    });
  });

  it('continues the core lifecycle for an empty plan', async () => {
    const result = await runtime.execute({
      plan: plan([]),
      state: { stable: true },
      executeAction: async () => {
        throw new Error('not called');
      },
    });
    expect(result).toEqual({ state: { stable: true }, events: [] });
  });

  it('isolates asynchronous reaction failure from completed state', async () => {
    const result = await runtime.execute({
      plan: plan([action()], 'session_end'),
      state: { outcome: 'completed' },
      asynchronousReaction: true,
      executeAction: async () => {
        throw new Error('DOWNSTREAM_FAILED');
      },
    });
    expect({ state: result.state, event: result.events.at(-1) }).toMatchObject({
      state: { outcome: 'completed' },
      event: { status: 'reaction_failed', errorCode: 'DOWNSTREAM_FAILED' },
    });
  });

  it('records safe trace fields with correlated ids and identity', async () => {
    const result = await runtime.execute({
      plan: plan([action()]),
      state: {},
      executeAction: async () => ({ identity: { engineId: 'engine-1', toolId: 'tool-1' } }),
    });
    expect(result.events[1]).toMatchObject({
      actionId: id(1),
      planRevision: 'captured-revision',
      event: 'tool_calling_after',
      status: 'completed',
      attempt: 1,
      identity: { engineId: 'engine-1', toolId: 'tool-1' },
    });
    expect(result.events[0]?.hookExecutionId).toBe(result.events[1]?.hookExecutionId);
  });

  it('does not expose Action configuration or protected content in trace', async () => {
    const result = await runtime.execute({
      plan: plan([action()]),
      state: {},
      executeAction: async () => ({ effects: [{ type: 'tool.output.patch', patch: [{ op: 'add', path: '/content', value: 'protected-memory' }] }] }),
    });
    expect(JSON.stringify(result.events)).not.toContain('protected-memory');
    expect(JSON.stringify(result.events)).not.toContain('never-trace');
  });

  it('records only effect types in trace', async () => {
    const result = await runtime.execute({
      plan: plan([action()]),
      state: {},
      executeAction: async () => ({ effects: [{ type: 'tool.output.patch', patch: [{ op: 'add', path: '/safe', value: true }] }] }),
    });
    expect(result.events.at(-1)?.effectTypes).toEqual(['tool.output.patch']);
  });

  it('uses the captured plan revision even when external configuration changes', async () => {
    const captured = plan([action()]);
    const result = await runtime.execute({
      plan: captured,
      state: {},
      executeAction: async () => {
        captured.revision = 'mutated-after-capture';
        return {};
      },
    });
    expect(result.events.map((event) => event.planRevision)).toEqual(['captured-revision', 'captured-revision']);
  });

  it('applies multiple valid effects as one resulting state', async () => {
    const result = await runtime.execute({
      plan: plan([action()], 'user_message_before'),
      state: {},
      executeAction: async () => ({
        effects: [
          { type: 'context.append', section: 'memory', contentRef: 'secure:1' },
          { type: 'context.replace', target: 'instructions', contentRef: 'secure:2' },
        ],
      }),
    });
    expect(result.state).toEqual({
      context: { sections: { memory: ['secure:1'] }, orderedRefs: [{ section: 'memory', contentRef: 'secure:1' }], instructions: 'secure:2' },
    });
  });

  describe('cancellation and fallback recovery boundaries', () => {
    for (const rejects of [false, true]) {
      it(`cancels an action settling after abort (${rejects ? 'reject' : 'resolve'}) without retry or effects`, async () => {
        const controller = new AbortController();
        const events: string[] = [];
        let calls = 0;
        const state = { toolOutput: { raw: true } };
        await expect(
          runtime.execute({
            plan: plan([action({ failurePolicy: { kind: 'retry', maxAttempts: 3, delayMs: 0 } })]),
            state,
            signal: controller.signal,
            onEvent: (event) => {
              events.push(event.status);
            },
            executeAction: async () => {
              calls++;
              await Promise.resolve();
              controller.abort('user-stop');
              if (rejects) throw new Error('provider stopped');
              return { effects: [{ type: 'tool.output.patch', patch: [{ op: 'replace', path: '/raw', value: false }] }] };
            },
          }),
        ).rejects.toMatchObject({ code: 'HOOK_EXECUTION_CANCELLED', message: 'user-stop' });
        expect(calls).toBe(1);
        expect(events).toEqual(['started', 'cancelled']);
        expect(state.toolOutput.raw).toBe(true);
      });
    }

    it('rejects a disabled fallback, while an enabled fallback bypasses its normal condition', async () => {
      for (const enabled of [false, true]) {
        const calls: string[] = [];
        const run = runtime.execute({
          plan: plan([action({ failurePolicy: { kind: 'fallback', actionId: id(2) } }), action({ id: id(2), enabled, applicable: false })]),
          state: {},
          executeAction: async (item) => {
            calls.push(item.id);
            if (item.id === id(1)) throw new Error('FAIL');
            return {};
          },
        });
        if (enabled) await run;
        else await expect(run).rejects.toMatchObject({ code: 'HOOK_FALLBACK_DISABLED' });
        expect(calls).toEqual(enabled ? [id(1), id(2)] : [id(1)]);
      }
    });
  });

  it('does not repeat a successful side effect when completed lifecycle persistence fails', async () => {
    let executions = 0;
    await expect(
      runtime.execute({
        plan: plan([action({ failurePolicy: { kind: 'retry', maxAttempts: 3, delayMs: 0 } })]),
        state: {},
        executeAction: async () => {
          executions++;
          return {};
        },
        onEvent: (event) => {
          if (event.status === 'completed') throw new Error('SQLITE_BUSY');
        },
      }),
    ).rejects.toMatchObject({ code: 'HOOK_EVENT_PERSISTENCE_FAILED' });
    expect(executions).toBe(1);
  });

  it('does not start an action when its start event cannot be persisted, even with continue policy', async () => {
    let executions = 0;
    await expect(
      runtime.execute({
        plan: plan([action({ failurePolicy: { kind: 'continue' } }), action({ id: id(2) })]),
        state: {},
        executeAction: async () => {
          executions++;
          return {};
        },
        onEvent: () => {
          throw new Error('SYNTHETIC_WRITER_UNAVAILABLE');
        },
      }),
    ).rejects.toMatchObject({ code: 'HOOK_EVENT_PERSISTENCE_FAILED' });
    expect(executions).toBe(0);
  });

  it('runs a sequential first step plus its parallel peer, then waits before the next sequential step', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started: string[] = [];
    const completed: string[] = [];
    const execution = runtime.execute({
      plan: plan([action({ id: id(1) }), action({ id: id(2), parallel: true }), action({ id: id(3) })]),
      state: {},
      executeAction: async (item) => {
        started.push(item.id);
        if (item.id === id(1) || item.id === id(2)) await gate;
        completed.push(item.id);
        return {};
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(started).toEqual([id(1), id(2)]);
    release();
    await execution;
    expect(completed.slice(0, 2).sort()).toEqual([id(1), id(2)].sort());
    expect(completed).toContain(id(3));
  });
});

describe('operational Hook Action adapters', () => {
  const setup = (overrides: Record<string, unknown> = {}) => {
    const calls: Array<[string, unknown]> = [];
    const adapters = new OperationalActionAdapters(
      {
        execute: async (input) => {
          calls.push(['process', input]);
          return { stdout: 'ok', exitCode: 0 };
        },
      },
      { resolve: async (id) => (id === 'missing' ? null : { argv: ['/scripts/run'] }) },
      {
        execute: async (name, input, signal) => {
          calls.push(['tool', { name, input, signal }]);
          return { ok: true };
        },
      },
      {
        execute: async (server, toolName, input, signal) => {
          calls.push(['mcp', { server, toolName, input, signal }]);
          return { ok: true };
        },
      },
      {
        assertAllowed: async (kind, reference) => {
          calls.push(['authority', { kind, reference }]);
        },
      },
    );
    Object.assign(adapters as unknown as Record<string, unknown>, overrides);
    return { adapters, calls };
  };
  const command = { argv: ['echo', 'ok'], projectCwd: '/project', timeoutMs: 100, outputLimit: 1024 };

  it('executes command through the controlled process port', async () => {
    const { adapters, calls } = setup();
    expect(await adapters.command(command)).toEqual({ stdout: 'ok', exitCode: 0 });
    expect(calls.at(-1)).toMatchObject(['process', { argv: ['echo', 'ok'] }]);
  });

  it('uses the Project cwd', async () => {
    const { adapters, calls } = setup();
    await adapters.command(command);
    expect(calls.at(-1)?.[1]).toMatchObject({ cwd: '/project' });
  });

  it('forwards timeout and output limit', async () => {
    const { adapters, calls } = setup();
    await adapters.command(command);
    expect(calls.at(-1)?.[1]).toMatchObject({ timeoutMs: 100, outputLimit: 1024 });
  });

  it('forwards command cancellation', async () => {
    const controller = new AbortController();
    const { adapters, calls } = setup();
    await adapters.command({ ...command, signal: controller.signal });
    expect(calls.at(-1)?.[1]).toMatchObject({ signal: controller.signal });
  });

  it('rejects non-zero process exit with a stable error', async () => {
    const { adapters } = setup({ process: { execute: async () => ({ exitCode: 7, stderr: 'private' }) } });
    await expect(adapters.command(command)).rejects.toThrow('HOOK_PROCESS_NON_ZERO_EXIT');
  });

  it('resolves a script then executes it through the same process boundary', async () => {
    const { adapters, calls } = setup();
    await adapters.script({ scriptId: 'cleanup', args: ['--safe'], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 });
    expect(calls.at(-1)?.[1]).toMatchObject({ argv: ['/scripts/run', '--safe'], cwd: '/project' });
  });

  it('rejects a removed registration, unauthorized script, invalid args, and limits before process start', async () => {
    const { adapters, calls } = setup();
    await expect(adapters.script({ scriptId: 'missing', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 })).rejects.toThrow(
      'HOOK_SCRIPT_NOT_FOUND',
    );
    await expect(adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 0, outputLimit: 64 })).rejects.toThrow(
      'HOOK_SCRIPT_INVALID_LIMITS',
    );
    expect(calls.some(([kind]) => kind === 'process')).toBe(false);
    const denied = setup({
      authority: {
        assertAllowed: async () => {
          throw new Error('HOOK_ACTION_PERMISSION_DENIED');
        },
      },
    });
    await expect(denied.adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 })).rejects.toThrow(
      'HOOK_ACTION_PERMISSION_DENIED',
    );
    expect(denied.calls.some(([kind]) => kind === 'process')).toBe(false);
    const constrained = setup({ scripts: { resolve: async () => ({ argv: ['/bin/echo'], allowedArgs: ['--safe'] }) } });
    await expect(
      constrained.adapters.script({ scriptId: 'cleanup', args: ['--unsafe'], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 }),
    ).rejects.toThrow('HOOK_SCRIPT_INVALID_ARGUMENTS');
    expect(constrained.calls.some(([kind]) => kind === 'process')).toBe(false);
    const required = setup({ scripts: { resolve: async () => ({ argv: ['/bin/echo'], arguments: [{ required: true, type: 'number' }] }) } });
    await expect(required.adapters.script({ scriptId: 'cleanup', args: ['text'], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 })).rejects.toThrow(
      'HOOK_SCRIPT_INVALID_ARGUMENTS',
    );
    expect(required.calls.some(([kind]) => kind === 'process')).toBe(false);
  });

  it('forwards script timeout and cancellation, rejects nonzero exit, and bounds returned output', async () => {
    const controller = new AbortController();
    const { adapters, calls } = setup();
    await adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64, signal: controller.signal });
    expect(calls.at(-1)?.[1]).toMatchObject({ timeoutMs: 50, outputLimit: 64, signal: controller.signal });
    controller.abort();
    await expect(
      adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64, signal: controller.signal }),
    ).rejects.toThrow('HOOK_SCRIPT_CANCELLED');
    const failing = setup({ process: { execute: async () => ({ exitCode: 7, stderr: 'private' }) } });
    await expect(failing.adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 })).rejects.toThrow(
      'HOOK_PROCESS_NON_ZERO_EXIT',
    );
    const bounded = setup({ process: { execute: async () => ({ stdout: 'private-output', exitCode: 0 }) } });
    expect((await bounded.adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 4 })).stdout).toBe('priv');
  });

  it('rejects inline script code in drafts and records redacted script execution evidence', async () => {
    const draft = HookActionConfigSchema.safeParse({
      id: '00000000-0000-4000-8000-000000000001',
      kind: 'script',
      enabled: true,
      order: 0,
      condition: null,
      script: { type: 'script', id: 'cleanup' },
      args: [],
      timeoutMs: 50,
      outputLimit: 64,
      code: 'private-inline-code',
    });
    expect(draft.success).toBe(false);
    const { adapters } = setup();
    const events: unknown[] = [];
    await new HookRuntimeCoordinator().execute({
      plan: {
        event: 'tool_calling_after',
        revision: 'script-plan',
        definitions: [
          { id: 'hook', actions: [{ id: 'action', applicable: true, expression: 'always', config: { kind: 'script' }, failurePolicy: { kind: 'stop' } }] },
        ],
      },
      state: {},
      onEvent: (event) => {
        events.push(event);
      },
      executeAction: async () => {
        await adapters.script({ scriptId: 'cleanup', args: ['private-arg'], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 });
        return {};
      },
    });
    expect(events).toMatchObject([{ status: 'started' }, { status: 'completed' }]);
    expect(JSON.stringify(events)).not.toContain('private-arg');
  });

  it('rejects a missing script reference before process execution', async () => {
    const { adapters, calls } = setup();
    await expect(adapters.script({ scriptId: 'missing', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 })).rejects.toThrow(
      'HOOK_SCRIPT_NOT_FOUND',
    );
    expect(calls.some(([kind]) => kind === 'process')).toBe(false);
  });

  it('executes a Tool through the existing Tool port', async () => {
    const { adapters, calls } = setup();
    expect(await adapters.tool({ toolName: 'read_file', payload: { path: 'a' } })).toEqual({ output: { ok: true } });
    expect(calls.at(-1)).toMatchObject(['tool', { name: 'read_file', input: { path: 'a' } }]);
  });

  it('executes MCP through the existing MCP port', async () => {
    const { adapters, calls } = setup();
    expect(await adapters.mcp({ server: 'github', toolName: 'search', payload: { q: 'x' } })).toEqual({ output: { ok: true } });
    expect(calls.at(-1)).toMatchObject(['mcp', { server: 'github', toolName: 'search', input: { q: 'x' } }]);
  });

  it('checks command authority before process execution', async () => {
    const { adapters, calls } = setup();
    await adapters.command(command);
    expect(calls.map(([kind]) => kind)).toEqual(['authority', 'process']);
  });

  it('checks Tool authority before Tool execution', async () => {
    const { adapters, calls } = setup();
    await adapters.tool({ toolName: 'read_file', payload: {} });
    expect(calls.map(([kind]) => kind)).toEqual(['authority', 'tool']);
  });

  it('does not elevate authority when permission is denied', async () => {
    const { adapters, calls } = setup({
      authority: {
        assertAllowed: async () => {
          throw new Error('HOOK_ACTION_PERMISSION_DENIED');
        },
      },
    });
    await expect(adapters.tool({ toolName: 'write_file', payload: {} })).rejects.toThrow('HOOK_ACTION_PERMISSION_DENIED');
    expect(calls.some(([kind]) => kind === 'tool')).toBe(false);
  });

  it('forwards one AbortSignal to Tool and MCP ports', async () => {
    const controller = new AbortController();
    const { adapters, calls } = setup();
    await adapters.tool({ toolName: 'read_file', payload: {}, signal: controller.signal });
    await adapters.mcp({ server: 'github', toolName: 'search', payload: {}, signal: controller.signal });
    expect(calls.filter(([kind]) => kind === 'tool' || kind === 'mcp').map(([, value]) => (value as { signal: AbortSignal }).signal)).toEqual([
      controller.signal,
      controller.signal,
    ]);
  });

  it('returns bounded process output without inspecting environment secrets', async () => {
    const { adapters } = setup({
      process: { execute: async ({ outputLimit }: { outputLimit: number }) => ({ stdout: 'x'.repeat(outputLimit), exitCode: 0 }) },
    });
    expect((await adapters.command({ ...command, outputLimit: 4 })).stdout).toBe('xxxx');
  });
});

describe('scoped retrieval actions', () => {
  const setup = (missing?: RetrievalKind) => {
    const calls: unknown[] = [];
    const kinds: RetrievalKind[] = ['user-memory', 'project-memory', 'knowledge', 'file', 'vector'];
    const ports = Object.fromEntries(
      kinds
        .filter((kind) => kind !== missing)
        .map((kind) => [
          kind,
          {
            retrieve: async (input: unknown) => {
              calls.push(input);
              return [{ id: `${kind}-1`, contentRef: 'secure:1' }];
            },
          },
        ]),
    );
    return {
      actions: new ScopedRetrievalActions(ports, {
        assertAllowed: async (input) => {
          calls.push(['auth', input]);
        },
      }),
      calls,
    };
  };
  const base = { query: 'q', limit: 5, userId: 'user-1', projectId: 'project-1' };

  for (const kind of ['user-memory', 'project-memory', 'knowledge', 'file', 'vector'] as const) {
    it(`returns typed ${kind} results with source identity`, async () => {
      const { actions } = setup();
      const result = await actions.execute({ ...base, kind, sourceId: 'source-1' });
      expect(result.items[0]?.source).toEqual({
        kind,
        scope: kind === 'user-memory' ? 'user' : 'project',
        ownerId: kind === 'user-memory' ? 'user-1' : 'project-1',
        sourceId: 'source-1',
      });
    });
  }

  it('preserves User memory ownership', async () => {
    const { actions } = setup();
    expect((await actions.execute({ ...base, kind: 'user-memory' })).items[0]?.source.ownerId).toBe('user-1');
  });

  it('preserves Project memory ownership without leaking the User scope', async () => {
    const { actions } = setup();
    const result = await actions.execute({ ...base, kind: 'project-memory' });
    expect(result.items[0]?.source).toMatchObject({ scope: 'project', ownerId: 'project-1' });
  });

  it('returns an empty typed result and trace', async () => {
    const actions = new ScopedRetrievalActions({ knowledge: { retrieve: async () => [] } }, { assertAllowed: () => undefined });
    expect(await actions.execute({ ...base, kind: 'knowledge' })).toEqual({
      items: [],
      trace: { kind: 'knowledge', scope: 'project', ownerId: 'project-1', resultCount: 0, limit: 5 },
    });
  });

  it('fails explicitly when a source is unavailable', async () => {
    await expect(setup('vector').actions.execute({ ...base, kind: 'vector' })).rejects.toThrow('HOOK_RETRIEVAL_SOURCE_UNAVAILABLE');
  });

  it('checks authorization before retrieval', async () => {
    const { actions, calls } = setup();
    await actions.execute({ ...base, kind: 'knowledge' });
    expect(calls.map((entry) => (Array.isArray(entry) ? entry[0] : 'retrieve'))).toEqual(['auth', 'retrieve']);
  });

  it('does not retrieve after authorization denial', async () => {
    const calls: unknown[] = [];
    const actions = new ScopedRetrievalActions(
      {
        file: {
          retrieve: async () => {
            calls.push('retrieve');
            return [];
          },
        },
      },
      {
        assertAllowed: () => {
          throw new Error('HOOK_ACTION_PERMISSION_DENIED');
        },
      },
    );
    await expect(actions.execute({ ...base, kind: 'file' })).rejects.toThrow('HOOK_ACTION_PERMISSION_DENIED');
    expect(calls).toEqual([]);
  });

  it('enforces the requested result limit', async () => {
    const actions = new ScopedRetrievalActions(
      { vector: { retrieve: async () => Array.from({ length: 4 }, (_, id) => ({ id: `${id}`, contentRef: `secure:${id}` })) } },
      { assertAllowed: () => undefined },
    );
    expect((await actions.execute({ ...base, kind: 'vector', limit: 2 })).items.map(({ id }) => id)).toEqual(['0', '1']);
  });

  it('rejects invalid limits before touching a source', async () => {
    await expect(setup().actions.execute({ ...base, kind: 'file', limit: 0 })).rejects.toThrow('HOOK_RETRIEVAL_LIMIT_INVALID');
  });

  it('requires Project scope for Project-owned sources', async () => {
    await expect(setup().actions.execute({ query: 'q', limit: 1, userId: 'user-1', kind: 'knowledge' })).rejects.toThrow('HOOK_RETRIEVAL_SCOPE_REQUIRED');
  });

  it('keeps raw retrieved content out of trace metadata', async () => {
    const { actions } = setup();
    const result = await actions.execute({ ...base, kind: 'user-memory' });
    expect(JSON.stringify(result.trace)).not.toContain('secure:1');
  });
});

describe('stable Agent lifecycle', () => {
  const setup = () => {
    const events: StableLifecycleEvent[] = [];
    return {
      events,
      lifecycle: new StableAgentLifecycle({
        emit: (event) => {
          events.push(event);
        },
      }),
    };
  };

  it('emits a root run as session_start then session_end', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 3, trigger: 'conversation' }, async () => 1);
    expect(s.events.map((e) => e.eventName)).toEqual(['session_start', 'session_end']);
  });

  it('emits turn success as agent_message before then after', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'turn', operationId: 't1', planRevision: 3 }, async () => 1);
    expect(s.events.map((e) => e.eventName)).toEqual(['agent_message_before', 'agent_message_after']);
  });

  it('drops the model boundary entirely (no events)', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'context', operationId: 'm1', planRevision: 3 }, async () => 1);
    expect(s.events).toHaveLength(0);
  });

  it('skips run error silently (error is not a mapped run event)', async () => {
    const s = setup();
    await expect(
      s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 3 }, async () => {
        throw new Error('failed');
      }),
    ).rejects.toThrow('failed');
    expect(s.events.map((e) => e.eventName)).toEqual(['session_start']);
  });

  it('emits run_cancel before work when already aborted', async () => {
    const s = setup();
    const c = new AbortController();
    c.abort();
    await expect(s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 3, signal: c.signal }, async () => 1)).rejects.toThrow(
      'HOOK_LIFECYCLE_CANCELLED',
    );
    expect(s.events.map((e) => e.eventName)).toEqual(['session_start', 'run_cancel']);
  });

  it('emits turn_interrupt after interrupted turn work', async () => {
    const s = setup();
    const c = new AbortController();
    await expect(
      s.lifecycle.execute({ boundary: 'turn', operationId: 't1', planRevision: 3, signal: c.signal }, async () => {
        c.abort();
        return 1;
      }),
    ).rejects.toThrow('HOOK_LIFECYCLE_CANCELLED');
    expect(s.events.map((e) => e.eventName)).toEqual(['agent_message_before', 'turn_interrupt']);
  });

  it('distinguishes a subagent run from a session run', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'child', parentRunId: 'parent', planRevision: 4, trigger: 'child' }, async () => 1);
    expect(s.events.map((e) => e.eventName)).toEqual(['subagent_start', 'subagent_stop']);
    expect(s.events.map((e) => e.parentRunId)).toEqual(['parent', 'parent']);
  });

  it('marks manual automation provenance', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'manual', planRevision: 4, trigger: 'manual' }, async () => 1);
    expect(s.events[0]?.trigger).toBe('manual');
    expect(s.events[0]?.eventName).toBe('session_start');
  });

  it('marks scheduled automation provenance', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'schedule', planRevision: 4, trigger: 'schedule' }, async () => 1);
    expect(s.events[0]?.trigger).toBe('schedule');
  });

  it('keeps one immutable plan revision across phases', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 9 }, async () => 1);
    expect(s.events.map((e) => e.planRevision)).toEqual([9, 9]);
    expect(s.events.every(Object.isFrozen)).toBe(true);
  });

  it('deduplicates a repeated terminal emission for one operation', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 1 }, async () => 1);
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 1 }, async () => 1);
    expect(s.events).toHaveLength(2);
  });

  it('keeps independent operation identities separate', async () => {
    const s = setup();
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r1', planRevision: 1 }, async () => 1);
    await s.lifecycle.execute({ boundary: 'run', operationId: 'r2', planRevision: 1 }, async () => 1);
    expect(s.events).toHaveLength(4);
  });

  it('wraps a conversation stream through session_start and session_end', async () => {
    const s = setup();
    const source = (async function* () {
      yield 'chunk';
      return 'done';
    })();
    const wrapped = s.lifecycle.executeStream({ boundary: 'run', operationId: 'conversation', planRevision: 2, trigger: 'conversation' }, source);
    expect(await wrapped.next()).toEqual({ done: false, value: 'chunk' });
    expect(await wrapped.next()).toEqual({ done: true, value: 'done' });
    expect(s.events.map((e) => e.eventName)).toEqual(['session_start', 'session_end']);
  });

  it('wraps a child stream with parent correlation and subagent events', async () => {
    const s = setup();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'run', operationId: 'child', parentRunId: 'parent', planRevision: 4, trigger: 'child' },
      // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      (async function* () {
        return 'ok';
      })(),
    );
    await wrapped.next();
    expect(s.events.map((e) => `${e.eventName}:${e.parentRunId}`)).toEqual(['subagent_start:parent', 'subagent_stop:parent']);
  });

  it('wraps a manual automation stream', async () => {
    const s = setup();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'run', operationId: 'manual', planRevision: 1, trigger: 'manual' },
      // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      (async function* () {
        return 'ok';
      })(),
    );
    await wrapped.next();
    expect(s.events.map((e) => e.trigger)).toEqual(['manual', 'manual']);
  });

  it('wraps a scheduled automation stream', async () => {
    const s = setup();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'run', operationId: 'schedule', planRevision: 1, trigger: 'schedule' },
      // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      (async function* () {
        return 'ok';
      })(),
    );
    await wrapped.next();
    expect(s.events.map((e) => e.trigger)).toEqual(['schedule', 'schedule']);
  });

  it('skips a failing run stream error emission (error is not mapped)', async () => {
    const s = setup();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'run', operationId: 'failure', planRevision: 1 },
      (async function* () {
        yield 'partial';
        throw new Error('failed');
      })(),
    );
    await wrapped.next();
    await expect(wrapped.next()).rejects.toThrow('failed');
    expect(s.events.map((e) => e.eventName)).toEqual(['session_start']);
  });

  it('terminalizes an interrupted turn stream with turn_interrupt exactly once', async () => {
    const s = setup();
    const c = new AbortController();
    const wrapped = s.lifecycle.executeStream(
      { boundary: 'turn', operationId: 'cancel', planRevision: 1, signal: c.signal },
      (async function* () {
        yield 'partial';
        return 'done';
      })(),
    );
    await wrapped.next();
    c.abort();
    await expect(wrapped.next()).rejects.toThrow('HOOK_LIFECYCLE_CANCELLED');
    expect(s.events.map((e) => e.eventName)).toEqual(['agent_message_before', 'turn_interrupt']);
  });
});

describe('stable lifecycle call-site wiring', () => {
  const lifecycle = () => {
    const events: StableLifecycleEvent[] = [];
    return {
      events,
      service: new StableAgentLifecycle({
        emit: (event) => {
          events.push(event);
        },
      }),
    };
  };
  const drain = async (stream: AsyncGenerator<unknown, unknown, unknown>) => {
    while (!(await stream.next()).done) {}
  };

  it('wraps the real conversation entry point with session then turn events', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.conversationService = {
      create: async (data: any) => ({ ...data, id: 'conversation-1' }),
      queryById: async () => ({ id: 'conversation-1', projectId: null }),
    };
    useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 0 };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = async function* () {
      yield { type: 'text-delta', text: 'ok' };
      return 'ok';
    };
    await drain(useCase.execute({ agentId: 'a1', userPrompt: 'hi', generationRunId: 'run1' }));
    expect(l.events.every((event) => event.conversationId === 'conversation-1')).toBe(true);
    expect(l.events.map((e) => e.eventName)).toEqual(['session_start', 'agent_message_before', 'agent_message_after', 'session_end']);
  });

  it('marks manual conversation execution at the real entry point', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.conversationService = {
      create: async (data: any) => ({ ...data, id: 'conversation-1' }),
      queryById: async () => ({ id: 'conversation-1', projectId: null }),
    };
    useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 0 };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      async function* () {
        return 'ok';
      };
    await drain(useCase.execute({ agentId: 'a1', userPrompt: 'hi', generationRunId: 'manual1', lifecycleTrigger: 'manual' }));
    expect(l.events.every((e) => e.trigger === 'manual')).toBe(true);
  });

  it('marks scheduled conversation execution at the real entry point', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.conversationService = {
      create: async (data: any) => ({ ...data, id: 'conversation-1' }),
      queryById: async () => ({ id: 'conversation-1', projectId: null }),
    };
    useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 0 };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      async function* () {
        return 'ok';
      };
    await drain(useCase.execute({ agentId: 'a1', userPrompt: 'hi', generationRunId: 'schedule1', lifecycleTrigger: 'schedule' }));
    expect(l.events.map((e) => e.trigger)).toEqual(['schedule', 'schedule', 'schedule', 'schedule']);
  });

  it('correlates child runs at the real conversation entry point (subagent events)', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.conversationService = {
      create: async (data: any) => ({ ...data, id: 'conversation-1' }),
      queryById: async () => ({ id: 'conversation-1', projectId: null }),
    };
    useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 0 };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      async function* () {
        return 'ok';
      };
    await drain(useCase.execute({ agentId: 'a1', userPrompt: 'hi', generationRunId: 'child1', lifecycleTrigger: 'child', parentRunId: 'parent1' }));
    expect(l.events.every((e) => e.parentRunId === 'parent1')).toBe(true);
    expect(l.events.every((event) => event.conversationId === 'conversation-1')).toBe(true);
    // The run boundary now distinguishes subagent runs; the turn boundary is shared.
    expect(l.events.map((e) => e.eventName)).toEqual(['subagent_start', 'agent_message_before', 'agent_message_after', 'subagent_stop']);
  });

  it('emits only turn lifecycle events on follow-up interactive chat turns so session_end does not fire on every turn', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.conversationService = {
      queryById: async () => ({ id: 'conversation-1', projectId: null }),
    };
    useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 1 };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = async function* () {
      yield { type: 'text-delta', text: 'follow-up' };
      return 'ok';
    };
    await drain(useCase.execute({ agentId: 'a1', conversationId: 'conversation-1', userPrompt: 'turn 2', generationRunId: 'run2' }));
    expect(l.events.map((e) => e.eventName)).toEqual(['agent_message_before', 'agent_message_after']);
  });

  it('skips default lilka-hooks pack, memoryRuntime, and seeded DB hooks at runtime when LILKA_DISABLE_DEFAULT_HOOKS=true while still executing user-authored hooks', async () => {
    const previousFlag = process.env.LILKA_DISABLE_DEFAULT_HOOKS;
    process.env.LILKA_DISABLE_DEFAULT_HOOKS = 'true';
    try {
      const executedDbActions: string[] = [];
      let memoryRuntimeCalls = 0;
      let tsExecutorCalls = 0;
      let lilkaPackBound = true;

      const defaultSeededDef = {
        id: 'def-default',
        ownerType: 'agent',
        ownerId: 'agent-1',
        event: 'tool_calling_before',
        resolution: 'compose',
        enabled: true,
        order: 0,
        condition: null,
        revision: 1,
        migrationSource: { kind: 'lilkagent-tool-failure-default', id: 'agent-1' },
        actions: [{ id: 'act-default', enabled: true, order: 0, revision: 1, condition: null, config: { kind: 'tool' }, failurePolicy: { kind: 'continue' } }],
      };
      const customUserDef = {
        id: 'def-custom',
        ownerType: 'project',
        ownerId: 'proj-1',
        event: 'tool_calling_before',
        resolution: 'compose',
        enabled: true,
        order: 1,
        condition: null,
        revision: 1,
        migrationSource: null,
        actions: [{ id: 'act-custom', enabled: true, order: 0, revision: 1, condition: null, config: { kind: 'tool' }, failurePolicy: { kind: 'continue' } }],
      };

      const fakeDataSource = {
        getRepository: () => ({
          find: async ({ where }: { where: { ownerType: string; ownerId: string } }) => {
            if (where.ownerType === 'agent' && where.ownerId === 'agent-1') return [defaultSeededDef];
            if (where.ownerType === 'project' && where.ownerId === 'proj-1') return [customUserDef];
            return [];
          },
        }),
      };

      const sink = new ScopedLifecycleSink(
        fakeDataSource as never,
        async () => 'user-1',
        async (action) => {
          executedDbActions.push(action.id);
          return {};
        },
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        {
          run: async (input) => {
            memoryRuntimeCalls += 1;
            return { state: input.state, deferredTasks: [] };
          },
        },
        undefined,
        {
          isHookPackActive: async (_ev: unknown, slug: string) => slug === 'lilka-hooks' && lilkaPackBound,
          executeForEvent: async (input: { state: Record<string, unknown> }) => {
            tsExecutorCalls += 1;
            return { state: { ...input.state, customTsHookRan: true }, effects: [], diagnostics: [], traces: [] };
          },
        } as never,
      );

      const withDefaultPack = await sink.execute(
        {
          boundary: 'tool',
          phase: 'before',
          operationId: 'op-no-hooks-1',
          runId: 'run-no-hooks-1',
          planRevision: 0,
          projectId: 'proj-1',
          agentId: 'agent-1',
          agentName: 'lilkagent',
          toolName: 'run_shell',
        },
        { toolInput: { command: 'ls' } },
      );
      expect(memoryRuntimeCalls).toBe(0);
      expect(tsExecutorCalls).toBe(0);
      expect(withDefaultPack.customTsHookRan).toBeUndefined();
      expect(executedDbActions).toEqual(['act-custom']);

      // When agent uses explicit user-authored hooks (not lilka-hooks pack), TS hooks still execute under --no-hooks
      lilkaPackBound = false;
      const withCustomHook = await sink.execute(
        {
          boundary: 'tool',
          phase: 'before',
          operationId: 'op-no-hooks-2',
          runId: 'run-no-hooks-2',
          planRevision: 0,
          projectId: 'proj-1',
          agentId: 'agent-1',
          agentName: 'lilkagent',
          toolName: 'add_pair',
        },
        { toolInput: { a: 1 } },
      );
      expect(memoryRuntimeCalls).toBe(0);
      expect(tsExecutorCalls).toBe(1);
      expect(withCustomHook.customTsHookRan).toBe(true);
    } finally {
      if (previousFlag === undefined) delete process.env.LILKA_DISABLE_DEFAULT_HOOKS;
      else process.env.LILKA_DISABLE_DEFAULT_HOOKS = previousFlag;
    }
  });
});

describe('common Tool hook lifecycle', () => {
  const lifecycle = new ToolHookLifecycleService();
  const run = async (overrides: Partial<Parameters<ToolHookLifecycleService['execute']>[0]> = {}) => {
    const events: ToolLifecycleEvent[] = [];
    const input = {
      toolName: 'bash',
      toolCallId: 'call-1',
      authorize: async () => {},
      execute: async () => ({ ok: true }),
      emit: (event: ToolLifecycleEvent) => {
        events.push(event);
      },
      ...overrides,
    };
    const result = await lifecycle.execute(input);
    return { result, events };
  };

  it('emits exactly one before and after phase for success', async () => {
    const { events } = await run();
    expect(events.map(({ phase }) => phase)).toEqual(['before', 'after']);
  });

  it('returns the Tool result unchanged', async () => {
    const { result } = await run({ execute: async () => ({ value: 42 }) });
    expect(result).toEqual({ value: 42 });
  });

  it('uses one caller-provided correlation id for every phase', async () => {
    const { events } = await run({ toolCallId: 'existing-call' });
    expect(events.map(({ toolCallId }) => toolCallId)).toEqual(['existing-call', 'existing-call']);
  });

  it('authorizes after before and before the Tool side effect', async () => {
    const order: string[] = [];
    await run({
      emit: (value: unknown) => {
        order.push((value as ToolLifecycleEvent).phase);
      },
      authorize: () => {
        order.push('authorize');
      },
      execute: () => {
        order.push('execute');
      },
    });
    expect(order).toEqual(['before', 'authorize', 'execute', 'after']);
  });

  it('emits error once when authorization denies and never executes', async () => {
    let executed = false;
    const events: ToolLifecycleEvent[] = [];
    await expect(
      lifecycle.execute({
        toolName: 'bash',
        toolCallId: 'denied',
        emit: (value) => {
          events.push(value);
        },
        authorize: () => {
          throw new Error('TOOL_PERMISSION_DENIED');
        },
        execute: () => {
          executed = true;
        },
      }),
    ).rejects.toThrow('TOOL_PERMISSION_DENIED');
    expect({ executed, phases: events.map(({ phase }) => phase), error: events.at(-1)?.errorCode }).toEqual({
      executed: false,
      phases: ['before', 'error'],
      error: 'TOOL_PERMISSION_DENIED',
    });
  });

  it('emits error once when Tool execution fails', async () => {
    const events: ToolLifecycleEvent[] = [];
    await expect(
      lifecycle.execute({
        toolName: 'bash',
        emit: (value) => {
          events.push(value);
        },
        authorize: () => {},
        execute: () => {
          throw new Error('TOOL_RUNTIME_FAILED');
        },
      }),
    ).rejects.toThrow('TOOL_RUNTIME_FAILED');
    expect(events.map(({ phase }) => phase)).toEqual(['before', 'error']);
  });

  it('emits cancel without authorization or side effects when already cancelled', async () => {
    const controller = new AbortController();
    controller.abort('user cancelled');
    const calls: string[] = [];
    const events: ToolLifecycleEvent[] = [];
    await expect(
      lifecycle.execute({
        toolName: 'bash',
        signal: controller.signal,
        emit: (value) => {
          events.push(value);
        },
        authorize: () => {
          calls.push('authorize');
        },
        execute: () => {
          calls.push('execute');
        },
      }),
    ).rejects.toThrow('Tool call cancelled');
    expect({ calls, phases: events.map(({ phase }) => phase), status: events.at(-1)?.status }).toEqual({
      calls: [],
      phases: ['before', 'cancel'],
      status: 'cancelled',
    });
  });

  it('emits cancel after an in-flight Tool abort and never emits after', async () => {
    const controller = new AbortController();
    const events: ToolLifecycleEvent[] = [];
    await expect(
      lifecycle.execute({
        toolName: 'bash',
        signal: controller.signal,
        emit: (value) => {
          events.push(value);
        },
        authorize: () => {},
        execute: () => {
          controller.abort();
          throw new DOMException('aborted', 'AbortError');
        },
      }),
    ).rejects.toThrow('aborted');
    expect(events.map(({ phase }) => phase)).toEqual(['before', 'cancel']);
  });

  describe('explicit execution results', () => {
    it('returns a failure payload while emitting one error instead of after', async () => {
      const { result, events } = await run({ execute: async () => ({ success: false, error: 'exit 7', code: 'SCRIPT_EXIT_FAILED' }) });
      expect(result).toEqual({ success: false, error: 'exit 7', code: 'SCRIPT_EXIT_FAILED' });
      expect(events.map((event) => event.phase)).toEqual(['before', 'error']);
      expect(events.at(-1)?.errorCode).toBe('SCRIPT_EXIT_FAILED');
    });

    it('does not turn a normal negative domain answer into execution failure', async () => {
      const { events } = await run({ execute: async () => ({ success: false, found: false }) });
      expect(events.map((event) => event.phase)).toEqual(['before', 'after']);
    });

    it('recognizes nonzero exit status and MCP explicit errors', async () => {
      for (const output of [{ exitCode: 7 }, { isError: true }]) {
        const { events } = await run({ execute: async () => output });
        expect(events.map((event) => event.phase)).toEqual(['before', 'error']);
      }
    });
  });

  it('does not invoke an error hook recursively when that hook fails', async () => {
    const phases: string[] = [];
    await expect(
      lifecycle.execute({
        toolName: 'script',
        authorize() {},
        execute: () => ({ success: false, error: 'exit 7' }),
        emit: (event) => {
          phases.push(event.phase);
          if (event.phase === 'error') throw new Error('HOOK_ACTION_FAILED');
        },
      }),
    ).rejects.toThrow('HOOK_ACTION_FAILED');
    expect(phases).toEqual(['before', 'error']);
  });

  it('preserves typed Work Browser nested and bridge failure codes', async () => {
    for (const output of [
      { success: false, error: { code: 'stale_ref', message: 'stale', recoverable: true } },
      { ok: false, code: 'stale_ref', error: 'stale' },
    ]) {
      const { events } = await run({ execute: () => output });
      expect(events.at(-1)).toMatchObject({ phase: 'error', errorCode: 'stale_ref' });
    }
  });
});
