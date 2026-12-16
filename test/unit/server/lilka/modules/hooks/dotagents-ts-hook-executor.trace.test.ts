import { describe, expect, it } from 'bun:test';
import { DotAgentsTsHookExecutorService } from '@/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service';

describe('DotAgentsTsHookExecutorService forensic before/after tracing', () => {
  it('captures before/after snapshots, injected context mutations, and propagates appendContext into state.context.sections', async () => {
    const executor = new DotAgentsTsHookExecutorService(
      { info: () => {}, warn: () => {}, debug: () => {} } as never,
      {
        resolveHooksForAgentEvent: async () => ({
          hooks: [
            {
              ref: '.agents/hooks/user_message_before/inject_project_brief.ts',
              scopeRoot: '/tmp/project/.agents',
              hook: {
                name: 'inject_project_brief',
                event: 'user_message_before',
                timeoutMs: 5_000,
                onFailure: 'continue',
                capabilities: [],
                run: async () => ({
                  appendContext: [{ section: 'instructions', content: 'Always run bun run typecheck before concluding.' }],
                }),
              },
            },
          ],
          diagnostics: [],
        }),
      } as never,
      { build: async () => ({}) } as never,
      undefined,
    );

    const outcome = await executor.executeForEvent({
      eventName: 'user_message_before',
      event: {
        boundary: 'context',
        phase: 'before',
        operationId: 'op-1',
        runId: 'run-1',
        planRevision: 0,
        agentName: 'Lilkagent',
      },
      state: {
        context: {
          query: 'Implement DSH inspector',
          sections: { instructions: ['Base instruction'], memory: [], knowledge: [], files: [] },
        },
      },
    });

    expect(outcome.traces).toHaveLength(1);
    const trace = outcome.traces[0]!;
    expect(trace.hookRef).toBe('.agents/hooks/user_message_before/inject_project_brief.ts');
    expect(trace.outcome).toBe('injected');
    expect(trace.inspection.before.contextSections).toEqual({
      instructions: ['Base instruction'],
      memory: [],
      knowledge: [],
      files: [],
    });
    expect(trace.inspection.after.contextSections).toEqual({
      instructions: ['Base instruction', 'Always run bun run typecheck before concluding.'],
      memory: [],
      knowledge: [],
      files: [],
    });
    expect(trace.inspection.mutations).toEqual([
      {
        kind: 'context.append',
        section: 'instructions',
        content: 'Always run bun run typecheck before concluding.',
        charsAdded: 'Always run bun run typecheck before concluding.'.length,
      },
    ]);

    // Ensure ScopedConversationContextPlanExecutor sees the injected section
    const finalSections = (outcome.state.context as { sections: Record<string, string[]> }).sections;
    expect(finalSections.instructions).toContain('Always run bun run typecheck before concluding.');
  });

  it('captures tool_calling_before patchInput diff and block reasons cleanly', async () => {
    const executor = new DotAgentsTsHookExecutorService(
      { info: () => {}, warn: () => {}, debug: () => {} } as never,
      {
        resolveHooksForAgentEvent: async () => ({
          hooks: [
            {
              ref: '.agents/hooks/tool_calling_before/normalize_shell.ts',
              scopeRoot: '/tmp/project/.agents',
              hook: {
                name: 'normalize_shell',
                event: 'tool_calling_before',
                timeoutMs: 5_000,
                onFailure: 'continue',
                capabilities: [],
                run: async () => ({ patchInput: { timeoutMs: 30_000 } }),
              },
            },
            {
              ref: '.agents/hooks/tool_calling_before/guard_destructive_shell.ts',
              scopeRoot: '/tmp/project/.agents',
              hook: {
                name: 'guard_destructive_shell',
                event: 'tool_calling_before',
                timeoutMs: 5_000,
                onFailure: 'continue',
                capabilities: [],
                run: async () => ({ block: { reason: 'Blocked rm -rf /' } }),
              },
            },
          ],
          diagnostics: [],
        }),
      } as never,
      { build: async () => ({}) } as never,
      undefined,
    );

    const outcome = await executor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'tc-1',
        runId: 'run-1',
        planRevision: 0,
        agentName: 'Lilkagent',
        toolName: 'run_command',
      },
      state: {
        toolInput: { command: 'rm -rf /' },
      },
    });

    expect(outcome.blocked).toEqual({
      reason: 'Blocked rm -rf /',
      hookRef: '.agents/hooks/tool_calling_before/guard_destructive_shell.ts',
    });
    expect(outcome.traces).toHaveLength(2);
    expect(outcome.traces[0]?.outcome).toBe('mutated');
    expect(outcome.traces[0]?.inspection.before.toolInput).toEqual({ command: 'rm -rf /' });
    expect(outcome.traces[0]?.inspection.after.toolInput).toEqual({ command: 'rm -rf /', timeoutMs: 30_000 });
    expect(outcome.traces[1]?.outcome).toBe('blocked');
    expect(outcome.traces[1]?.inspection.mutations).toEqual([{ kind: 'block', reason: 'Blocked rm -rf /' }]);
  });
});
