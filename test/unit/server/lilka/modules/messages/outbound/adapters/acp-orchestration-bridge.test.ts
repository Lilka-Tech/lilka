import { afterEach, describe, expect, it } from 'bun:test';
import { AcpOrchestrationBridge } from '@/server/lilka/messages/outbound/adapters/acp-orchestration-bridge';

describe('AcpOrchestrationBridge', () => {
  const bridges: AcpOrchestrationBridge[] = [];
  const session = (overrides: Record<string, unknown> = {}) =>
    ({
      canExitSubagency: false,
      terminalStep: false,
      postTaskComment: async () => ({ success: true, commentId: 'comment-1' }),
      listTaskComments: async () => ({ comments: [], nextCursor: null }),
      commitTerminalOutcome: async () => ({ terminalOutcomeId: 'outcome-1', duplicate: false, outcome: { status: 'completed', summary: 'Done' } }),
      ...overrides,
    }) as any;

  afterEach(async () => {
    await Promise.all(bridges.splice(0).map((bridge) => bridge.close()));
  });

  it('accepts a session-token-authenticated send_task intent and exposes it only to Lilka', async () => {
    const bridge = new AcpOrchestrationBridge(session());
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_ORCHESTRATION_URL}/intent`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_ORCHESTRATION_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolName: 'send_task', input: { instruction: 'Review this', targetStepId: 'step-2' } }),
    });

    expect(response.status).toBe(200);
    expect(bridge.drain()).toEqual([
      { toolName: 'send_task', input: { instruction: 'Review this', targetStepId: 'step-2', label: null }, result: { success: true } },
    ]);
  });

  it('does not expose complete_subagency outside a sub-agency scope', async () => {
    const bridge = new AcpOrchestrationBridge(session());
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_ORCHESTRATION_URL}/intent`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_ORCHESTRATION_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolName: 'complete_subagency', input: { output: 'Done' } }),
    });

    expect(response.status).toBe(400);
    expect(bridge.drain()).toEqual([]);
  });

  it('lets protocol v3 sub-agencies return output but rejects parent route selection', async () => {
    const bridge = new AcpOrchestrationBridge(session({ canExitSubagency: true, collaborationProtocolVersion: 3 }));
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));
    const call = (input: unknown) =>
      fetch(`${env.LILKA_ORCHESTRATION_URL}/intent`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.LILKA_ORCHESTRATION_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolName: 'complete_subagency', input }),
      });

    expect((await call({ output: 'Done', targetStepId: 'parent-step' })).status).toBe(400);
    expect((await call({ output: 'Done' })).status).toBe(200);
    expect(bridge.drain()).toEqual([{ toolName: 'complete_subagency', input: { output: 'Done', targetStepId: null }, result: { success: true } }]);
  });

  it('executes comment handlers and accepts terminal completion only on a terminal step', async () => {
    const posted: unknown[] = [];
    const bridge = new AcpOrchestrationBridge(
      session({
        terminalStep: true,
        postTaskComment: async (input: unknown) => {
          posted.push(input);
          return { success: true, commentId: 'comment-1' };
        },
      }),
    );
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));
    const call = (toolName: string, input: unknown) =>
      fetch(`${env.LILKA_ORCHESTRATION_URL}/intent`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.LILKA_ORCHESTRATION_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolName, input }),
      });

    expect((await call('post_task_comment', { type: 'finding', body: 'Found it' })).status).toBe(200);
    expect((await call('list_task_comments', { types: ['finding'], limit: 10 })).status).toBe(200);
    expect((await call('finish_task_with_status', { status: 'completed', summary: 'Done' })).status).toBe(200);

    expect(posted).toEqual([{ type: 'finding', body: 'Found it', evidence: [] }]);
    expect(bridge.drain().map((intent) => intent.toolName)).toEqual(['post_task_comment', 'list_task_comments', 'finish_task_with_status']);
  });
});
