import { afterEach, describe, expect, it } from 'bun:test';
import { AcpOrchestrationBridge } from '@/server/lilka/messages/outbound/adapters/acp-orchestration-bridge';

describe('AcpOrchestrationBridge', () => {
  const bridges: AcpOrchestrationBridge[] = [];

  afterEach(async () => {
    await Promise.all(bridges.splice(0).map((bridge) => bridge.close()));
  });

  it('accepts a session-token-authenticated send_task intent and exposes it only to Lilka', async () => {
    const bridge = new AcpOrchestrationBridge(false);
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_ORCHESTRATION_URL}/intent`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_ORCHESTRATION_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolName: 'send_task', input: { instruction: 'Review this', targetStepId: 'step-2' } }),
    });

    expect(response.status).toBe(200);
    expect(bridge.drain()).toEqual([{ toolName: 'send_task', input: { instruction: 'Review this', targetStepId: 'step-2' } }]);
  });

  it('does not expose complete_subagency outside a sub-agency scope', async () => {
    const bridge = new AcpOrchestrationBridge(false);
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
});
