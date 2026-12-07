import { expect, it } from 'bun:test';
import { matchesAcpTurn, validateAcpScenario } from '../fixtures/acp/scenario.mjs';
import { LOCAL_FRONTEND_CAMPAIGNS } from './local-campaigns.mjs';
import { optimisticAcpFeedbackFixture, releaseFeedbackBarrier } from './optimistic-acp-feedback.mjs';

it('holds actual ACP initialize and first content before allowing factual provider output and strict queued turn', () => {
  const scenario = optimisticAcpFeedbackFixture('success');
  validateAcpScenario(scenario);
  expect(scenario.lifecycle[0]).toEqual({ method: 'initialize', barrier: 'init-held' });
  expect(scenario.turns[0].steps.map((step) => step.type)).toEqual(['barrier', 'text', 'barrier', 'text']);
  expect(scenario.turns[0].steps[0].name).toBe('before-content');
  expect(scenario.turns[0].steps[2].name).toBe('provider-active');
  expect(matchesAcpTurn(scenario.turns[0], '<messages>\n' + JSON.stringify([{ role: 'user', content: 'V37_FEEDBACK_FIRST' }]) + '\n</messages>')).toBe(true);
  expect(matchesAcpTurn(scenario.turns[0], '<messages>\n' + JSON.stringify([{ role: 'user', content: 'V37_FEEDBACK_FIRST_extra' }]) + '\n</messages>')).toBe(
    false,
  );
  expect(scenario.turns[1].expectedUserMessage).toBe('V37_FEEDBACK_QUEUED');
  expect(LOCAL_FRONTEND_CAMPAIGNS).toContain('optimistic-acp-feedback');
});
it('cancel cannot accept the real submitted prompt and error uses actual terminal authentication lifecycle', () => {
  const cancelled = optimisticAcpFeedbackFixture('cancel'),
    failed = optimisticAcpFeedbackFixture('error');
  validateAcpScenario(cancelled);
  validateAcpScenario(failed);
  expect(cancelled.lifecycle[0].barrier).toBe('init-held');
  expect(cancelled.turns[0].expectedUserMessage).toBe('MUST_NOT_DISPATCH');
  expect(failed.lifecycle.map((step) => step.method)).toEqual(['initialize', 'authenticate']);
  expect(failed.lifecycle[1].error).toEqual({ code: -32001, message: 'authentication denied fixture' });
});

it('uses the actual endpoint control API to release initialize and content barriers in an owned subprocess', async () => {
  const { launchAcpFixture } = await import('../fixtures/acp/launch.mjs');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createInterface } = await import('node:readline');
  const directory = await mkdtemp(join(tmpdir(), 'feedback-acp-control-'));
  const fixture = await launchAcpFixture({
    directory,
    ownershipMode: process.env.LILKA_HARNESS_RUN_ID ? 'external-supervisor' : 'verified-pid',
    scenario: optimisticAcpFeedbackFixture('success'),
  });
  const messages: any[] = [];
  const lines = createInterface({ input: fixture.child.stdout });
  lines.on('line', (line) => {
    if (messages.length >= 64) throw Error('FEEDBACK_TEST_WIRE_BOUND');
    messages.push(JSON.parse(line));
  });
  const send = (id: number, method: string, params: any = {}) => fixture.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  const read = async (id: number) => {
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      const result = messages.find((value) => value.id === id);
      if (result) return result;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw Error('FEEDBACK_TEST_RESPONSE_TIMEOUT');
  };
  try {
    send(1, 'initialize');
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.name === 'init-held');
    expect(fixture.owned.size).toBe(1);
    expect(fixture.acceptedSequence).toHaveLength(0);
    expect(messages.some((value) => value.id === 1)).toBe(false);
    releaseFeedbackBarrier(fixture, 'init-held');
    expect((await read(1)).result.protocolVersion).toBe(1);
    send(2, 'session/new');
    const sessionId = (await read(2)).result.sessionId;
    const wire = (text: string) => [{ type: 'text', text: '<messages>\n' + JSON.stringify([{ role: 'user', content: text }]) + '\n</messages>' }];
    send(3, 'session/prompt', { sessionId, prompt: wire('V37_FEEDBACK_FIRST') });
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.name === 'before-content');
    expect(fixture.acceptedSequence).toHaveLength(1);
    expect(messages.filter((value) => value.method === 'session/update')).toHaveLength(0);
    releaseFeedbackBarrier(fixture, 'before-content');
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.name === 'provider-active');
    expect(messages.filter((value) => value.method === 'session/update')).toHaveLength(1);
    releaseFeedbackBarrier(fixture, 'provider-active');
    expect((await read(3)).result.stopReason).toBe('end_turn');
    send(4, 'session/prompt', { sessionId, prompt: wire('V37_FEEDBACK_QUEUED') });
    expect((await read(4)).result.stopReason).toBe('end_turn');
    fixture.assertScriptComplete();
    expect(fixture.acceptedSequence).toHaveLength(2);
    expect(() => releaseFeedbackBarrier(fixture, 'unknown')).toThrow('V37_UNKNOWN_FEEDBACK_BARRIER');
  } finally {
    const exited =
      fixture.child.exitCode !== null || fixture.child.signalCode !== null
        ? Promise.resolve()
        : new Promise<void>((resolve) => fixture.child.once('close', () => resolve()));
    await fixture.stop();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        exited,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('FEEDBACK_TEST_CHILD_NOT_EXITED')), 2000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      lines.close();
    }
    await rm(directory, { recursive: true, force: true });
  }
});
