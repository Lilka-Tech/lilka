import { afterEach, describe, expect, it } from 'bun:test';
import { AcpOrchestrationBridge } from '@/server/lilka/messages/outbound/adapters/acp-orchestration-bridge';

describe('AcpOrchestrationBridge', () => {
  const bridges: AcpOrchestrationBridge[] = [];
  const session = (overrides: Record<string, unknown> = {}) =>
    ({
      terminalStep: false,
      postTaskComment: async () => ({ success: true, commentId: 'comment-1' }),
      listTaskComments: async () => ({ comments: [], nextCursor: null }),
      ...overrides,
    }) as any;

  afterEach(async () => {
    await Promise.all(bridges.splice(0).map((bridge) => bridge.close()));
  });

  it('rejects unauthorized send_task destinations for terminal work steps', async () => {
    const bridge = new AcpOrchestrationBridge(
      session({
        terminalStep: true,
        completionMode: 'task_terminal',
        finalStepId: 'step-final',
        failStepId: 'step-fail',
        allowedNextStepIds: ['step-final', 'step-fail'],
        stepCatalog: [
          { id: 'step-final', name: 'Finalizado' },
          { id: 'step-fail', name: 'Falha' },
        ],
      }),
    );
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_ORCHESTRATION_URL}/intent`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_ORCHESTRATION_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolName: 'send_task', input: { instruction: 'Review this', targetStepId: 'Paralelo' } }),
    });

    expect(response.status).toBe(200);
    expect(bridge.drain()[0]?.result).toMatchObject({ success: false, code: 'SEND_TASK_UNKNOWN_TARGET' });
  });

  it('accepts a session-token-authenticated send_task intent and exposes it only to Lilka', async () => {
    const bridge = new AcpOrchestrationBridge(
      session({
        terminalStep: true,
        completionMode: 'task_terminal',
        finalStepId: 'step-final',
        failStepId: 'step-fail',
        allowedNextStepIds: ['step-final', 'step-fail'],
        stepCatalog: [
          { id: 'step-final', name: 'Finalizado' },
          { id: 'step-fail', name: 'Falha' },
        ],
      }),
    );
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_ORCHESTRATION_URL}/intent`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_ORCHESTRATION_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolName: 'send_task',
        input: { instruction: 'Review this', targetStepId: 'Finalizado', label: 'concluído' },
      }),
    });

    expect(response.status).toBe(200);
    expect(bridge.drain()).toEqual([
      {
        toolName: 'send_task',
        input: { instruction: 'Review this', targetStepId: 'step-final', label: 'concluído' },
        result: { success: true, targetStepId: 'step-final', label: 'concluído' },
      },
    ]);
  });

  it('rejects legacy complete_subagency intents', async () => {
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

  it('executes comment handlers', async () => {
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

    expect((await call('post_task_comment', { body: 'Found it' })).status).toBe(200);
    expect((await call('list_task_comments', { limit: 10 })).status).toBe(200);

    expect(posted).toEqual([{ body: 'Found it', evidence: [] }]);
    expect(bridge.drain().map((intent) => intent.toolName)).toEqual(['post_task_comment', 'list_task_comments']);
  });
});
