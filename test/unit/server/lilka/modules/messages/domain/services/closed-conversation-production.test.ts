import { afterEach, describe, expect, it } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OperationalResultView, parseOperationalResult } from '@/client/lilka/components/molecules/AgentMsg/OperationalResultView';
import { agentId, cleanup, conversationId, fixture, settle } from '../../../../../../../fixtures/cognitive-runtime/closed-conversation-production.fixture';

afterEach(() => {
  for (const close of cleanup.splice(0)) close();
});

describe('production closed conversation entry', () => {
  it('S1OA-32/33 materializes and executes the live granted advisor for open output', async () => {
    const f = fixture({ advisor: true, noTools: true });
    const prompt = 'Choose B and return a short justification.';
    const started = await f.router.startConversationGeneration({ agentId, conversationId, userPrompt: prompt } as any);
    const completed = await settle(f.service, started.runId);
    expect(completed.status).toBe('completed');
    expect(f.effects).toEqual([{ advisorId: '77777777-7777-4777-8777-777777777777', question: prompt }]);
    const result = JSON.parse(f.messages.at(-1).text);
    expect(result.outcomes.find((outcome: any) => outcome.kind === 'observation')).toMatchObject({
      capability: { kind: 'agent', id: 'advisor:77777777-7777-4777-8777-777777777777' },
      result: { text: 'B', advisorName: 'System 2 advisor' },
    });
  });

  it('S1OA-32 revalidates the advisor grant immediately before execution', async () => {
    const f = fixture({ advisor: true, noTools: true, revokeAdvisorAfterDecision: true });
    const started = await f.router.startConversationGeneration({ agentId, conversationId, userPrompt: 'Choose B.' } as any);
    await settle(f.service, started.runId);
    expect(f.effects).toEqual([]);
    expect(JSON.parse(f.messages.at(-1).text).outcomes.at(-1)).toMatchObject({
      status: 'partial',
      stopReason: 'capability_missing',
    });
  });

  it('S1OA-09 persists the complete argument provenance tuple for every source after guarded execution', async () => {
    const f = fixture({ missing: true, helper: true, allSources: true });
    const projectId = '44444444-4444-4444-8444-444444444444';
    const accountUserId = '55555555-5555-4555-8555-555555555555';
    const started = await f.router.startConversationGeneration({ agentId, conversationId, projectId, accountUserId, userPrompt: 'read status' } as any);
    const waiting = await settle(f.service, started.runId);
    expect(waiting.status).toBe('waiting_input');
    expect(f.effects).toEqual([{}]);
    await f.service.resumeClosedExecution({ runId: started.runId, expectedVersion: waiting.checkpointVersion!, values: { folder: 'src' } });
    const completed = await settle(f.service, started.runId);
    expect(completed.status).toBe('completed');
    const result = JSON.parse(f.messages.at(-1).text);
    const observation = result.outcomes.find((outcome: any) => outcome.kind === 'observation' && outcome.capability.id === 'registry:read_status');
    const version = observation.arguments.query.version;
    expect(version).toMatch(/^[a-f0-9]{16}$/);
    expect(
      Object.fromEntries(
        Object.entries(observation.arguments).map(([name, raw]) => {
          const arg = raw as any;
          return [name, [arg.value, arg.source, arg.sourceId, arg.version, arg.evidence ?? []]];
        }),
      ),
    ).toEqual({
      query: ['read status', 'message_slot', 'request', version, [`conversation:${conversationId}`, 'validator:tool-schema']],
      folder: ['src', 'user_input', 'user_input:folder', version, []],
      accountName: ['caleul', 'prior_result', 'observation:1', version, ['jsonPath:$.accountName']],
      fixed: [7, 'constant', 'constant:fixed', version, []],
      order: ['newest', 'schema_default', 'schema:order:default', version, []],
      projectId: [projectId, 'active_project', 'project:id', version, []],
      cwd: ['/workspace', 'workspace_context', 'workspace:cwd', version, []],
      accountUserId: [accountUserId, 'authenticated_identity', 'identity:id', version, []],
      status: ['open', 'finite_choice', 'candidate:open', version, []],
    });
    expect(f.effects).toEqual([
      {},
      { query: 'read status', folder: 'src', accountName: 'caleul', fixed: 7, order: 'newest', projectId, cwd: '/workspace', accountUserId, status: 'open' },
    ]);
  });
  it('S1OA-24 persists and renders the exact failed operation and recoverable partial state', async () => {
    for (const [options, operation, capability, partial] of [
      [{ revoke: true }, 'read_status', 'registry:read_status', []],
      [{ failDecisionOnce: true }, 'loop', undefined, []],
      [{ helper: true, failTool: true }, 'read_status', 'registry:read_status', [{ accountName: 'caleul' }]],
    ] as const) {
      const f = fixture(options);
      const started = await f.router.startConversationGeneration({ agentId, userPrompt: 'read status' } as any);
      await settle(f.service, started.runId);
      const result = parseOperationalResult(f.messages.at(-1).text)!;
      expect(result.outcomes.at(-1)).toMatchObject({
        kind: 'conclusion',
        failedOperation: { operation, ...(capability ? { capability: { id: capability } } : {}) },
        partialResult: partial,
        recoverableAction: { kind: 'retry' },
      });
      const markup = renderToStaticMarkup(createElement(OperationalResultView, { result }));
      expect(markup).toContain(operation);
      expect(markup).not.toContain('Operation: runtime');
      expect(markup).toContain('retry');
      if (options.failTool) {
        expect(markup).toContain('status_backend_unavailable');
        expect(markup).toContain('caleul');
      }
      if (options.revoke) expect(markup).toContain('capability_missing');
    }
  });
  it('blocks an unavailable executor, unsupported kind and invalid required source before effects', async () => {
    for (const [options, expected] of [
      [{ unavailableEngine: true }, 'loop: decision_executor_unavailable'],
      [{ unsupportedKind: true }, 'loop: decision_question_kind_unsupported:choice'],
      [{ invalidSource: true }, 'query:schema_validation_failed'],
    ] as const) {
      const f = fixture(options);
      await expect(
        f.sessions.inspect({
          agentId,
          conversationId,
          userPrompt: 'read status',
        } as any),
      ).rejects.toThrow(expected);
      expect(f.effects).toEqual([]);
      expect(f.requests).toEqual([]);
    }
  });
  it('inspection shares the live request and codec without running inference or effects (S1OA-19)', async () => {
    const f = fixture({ missing: true });
    const preview = await f.sessions.inspect({
      agentId,
      conversationId,
      userPrompt: 'read status',
    } as any);
    expect(f.requests).toEqual([]);
    expect(f.messages).toEqual([]);
    expect(f.effects).toEqual([]);
    expect(preview?.materialization[0]?.requiredInput).toEqual(['folder']);
    expect(preview?.materialization[0]?.arguments.query?.source).toBe('message_slot');
    expect(preview?.limits).toEqual({
      maxSteps: 16,
      maxEffects: 8,
      maxNoProgress: 0,
      timeoutMs: 30000,
    });
    const started = await f.router.startConversationGeneration({
      agentId,
      conversationId,
      userPrompt: 'read status',
    } as any);
    const run = await settle(f.service, started.runId);
    expect((preview?.contract as any).wire).toEqual(f.requests[0]);
    expect(run.closedTrace?.[0]?.engine).toEqual({
      kind: 'decision',
      configuredEngineId: '33333333-3333-4333-8333-333333333333',
      provider: 'decision',
    });
    expect(run.closedTrace?.[0]?.questionId).toBe('next_action');
    expect(run.closedTrace?.[0]?.normalized).toMatchObject({
      kind: 'choice',
      disposition: 'qualified',
    });
  });
  it('disjoint policy restrictions empty the production proposal catalog and block live execution', async () => {
    for (const option of [{ disjoint: true }, { revokeFilter: true }]) {
      const f = fixture(option);
      const started = await f.router.startConversationGeneration({
        agentId,
        userPrompt: 'read status',
      } as any);
      await settle(f.service, started.runId);
      expect(f.effects).toEqual([]);
      expect(f.generativeCalls()).toBe(0);
      expect(JSON.parse(f.messages.at(-1).text).outcomes.at(-1).stopReason).toBe(option.disjoint ? 'no_authorized_capabilities' : 'capability_missing');
    }
  });
  it('uses an authorized helper observation as an argument of the next selected effect', async () => {
    const f = fixture({ helper: true });
    const started = await f.router.startConversationGeneration({
      agentId,
      userPrompt: 'read my project status',
    } as any);
    const run = await settle(f.service, started.runId);
    expect(run.status).toBe('completed');
    expect(f.effects).toEqual([{}, { query: 'read my project status', accountName: 'caleul' }]);
    expect(run.closedTrace?.filter((entry) => entry.kind === 'effect').at(-1)?.argumentProvenance).toEqual({
      query: 'message_slot',
      accountName: 'prior_result',
    });
    expect(f.generativeCalls()).toBe(0);
    expect(run.closedTrace?.filter((entry) => entry.kind === 'decision').map((entry) => entry.questionId)).toEqual([
      'next_action',
      'goal_satisfied',
      'next_action',
      'goal_satisfied',
    ]);
    expect(run.closedTrace?.at(-1)).toMatchObject({
      questionId: 'goal_satisfied',
      probabilityThreshold: 0.5,
      threshold: 0,
      probability: 1,
      outcome: 'done',
    });
    expect(run.closedTrace?.find((entry) => entry.kind === 'effect')?.effectIdentity).toMatchObject({
      capabilityId: 'registry:read_identity',
      proposalId: 'proposal:registry:read_identity',
    });
  });
  it('preserves a separately invoked helper decision and its normalized identity in execution order', async () => {
    const f = fixture({ helper: true, helperViaResolver: true });
    const started = await f.router.startConversationGeneration({
      agentId,
      conversationId,
      userPrompt: 'read my project status',
    } as any);
    const run = await settle(f.service, started.runId);
    expect(run.status).toBe('completed');
    expect(run.closedTrace?.filter((entry) => entry.kind === 'decision').map((entry) => entry.questionId)).toEqual([
      'next_action',
      'resolve_context',
      'next_action',
      'goal_satisfied',
    ]);
    expect(run.closedTrace?.[1]?.normalized).toMatchObject({
      kind: 'choice',
      selectedId: 'proposal:registry:read_identity',
      disposition: 'qualified',
    });
    expect(f.effects).toEqual([{}, { query: 'read my project status', accountName: 'caleul' }]);
    expect(
      JSON.parse(f.messages.at(-1).text).outcomes.find((outcome: any) => outcome.kind === 'observation' && outcome.capability.id === 'registry:read_status')
        .arguments.accountName,
    ).toMatchObject({
      value: 'caleul',
      source: 'prior_result',
      sourceId: 'observation:1',
    });
  });
  it('public router constructs a real typed session, executes permitted tool and persists native output', async () => {
    const f = fixture();
    const started = await f.router.startConversationGeneration({
      agentId,
      userPrompt: 'read project status',
    } as any);
    const run = await settle(f.service, started.runId);
    expect(run.status).toBe('completed');
    expect(run.executorKind).toBe('closed');
    expect(f.effects).toEqual([{ query: 'read project status' }]);
    expect(f.generativeCalls()).toBe(0);
    expect(JSON.parse(f.messages[1].text).outcomes).toContainEqual(
      expect.objectContaining({
        kind: 'observation',
        result: { status: 'ready', evidence: 'project:local' },
      }),
    );
    expect(f.rows.get(started.runId).capabilitySetHash).toMatch(/^[a-f0-9]+$/);
    const events = [];
    for await (const event of f.service.subscribe(started.runId)) events.push(event);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'closed-execution-result',
        result: expect.objectContaining({ status: 'completed', effects: 1 }),
      }),
    );
  });
  it('rechecks live permission after provider selection', async () => {
    const f = fixture({ revoke: true });
    const run = await f.router.startConversationGeneration({
      conversationId,
      agentId,
      userPrompt: 'read status',
    } as any);
    await settle(f.service, run.runId);
    expect(f.effects).toEqual([]);
    expect(f.generativeCalls()).toBe(0);
    expect(JSON.parse(f.messages.at(-1).text).outcomes.at(-1).stopReason).toBe('capability_missing');
  });
  it('persists schema-derived missing input without generating arguments', async () => {
    const f = fixture({ missing: true });
    const run = await f.router.startConversationGeneration({
      conversationId,
      agentId,
      userPrompt: 'read status',
    } as any);
    const waiting = await settle(f.service, run.runId);
    expect(waiting.status).toBe('waiting_input');
    expect(waiting.waitingInput?.schema).toEqual({
      type: 'object',
      properties: { folder: { type: 'string', minLength: 1 } },
      required: ['folder'],
      additionalProperties: false,
    });
    expect(f.effects).toEqual([]);
    expect(f.generativeCalls()).toBe(0);
  });
  it('S1OA-34/35/37 reports empty authority without attributing an engine invocation or suggesting retry', async () => {
    const closed = fixture({ noTools: true });
    const a = await closed.router.startConversationGeneration({
      conversationId,
      agentId,
      userPrompt: 'read status',
    } as any);
    const empty = await settle(closed.service, a.runId);
    expect(closed.effects).toEqual([]);
    expect(closed.requests).toEqual([]);
    expect(empty.closedTrace).toEqual([
      { sequence: 1, kind: 'catalog', proposalCount: 0, durationMs: expect.any(Number), outcome: 'no_authorized_capabilities' },
    ]);
    const emptyResult = JSON.parse(closed.messages.at(-1).text);
    expect(emptyResult.engine).toEqual({ kind: 'decision', provider: 'not_invoked' });
    expect(emptyResult.outcomes.at(-1)).toMatchObject({
      stopReason: 'no_authorized_capabilities',
      recoverableAction: { kind: 'none' },
    });
    const open = fixture({ generative: true });
    const b = await open.router.startConversationGeneration({
      conversationId,
      agentId,
      userPrompt: 'hello',
    } as any);
    expect((await settle(open.service, b.runId)).executorKind).toBe('generative');
    expect(open.generativeCalls()).toBe(1);
  });
});
