import { afterEach, describe, expect, it } from 'bun:test';
import { agentId, cleanup, conversationId, fixture, settle } from '../../../../../../../fixtures/cognitive-runtime/closed-conversation-production.fixture';

afterEach(() => {
  for (const close of cleanup.splice(0)) close();
});

describe('production closed conversation entry', () => {
  it('disjoint policy restrictions empty the production proposal catalog and block live execution', async () => {
    for (const option of [{ disjoint: true }, { revokeFilter: true }]) {
      const f = fixture(option);
      const started = await f.router.startConversationGeneration({ agentId, userPrompt: 'read status' } as any);
      await settle(f.service, started.runId);
      expect(f.effects).toEqual([]);
      expect(f.generativeCalls()).toBe(0);
      expect(JSON.parse(f.messages.at(-1).text).outcomes.at(-1).stopReason).toBe(option.disjoint ? 'abstained' : 'capability_missing');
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
  it('returns missing-capability abstention and preserves the generative dispatcher', async () => {
    const closed = fixture({ noTools: true });
    const a = await closed.router.startConversationGeneration({
      conversationId,
      agentId,
      userPrompt: 'read status',
    } as any);
    await settle(closed.service, a.runId);
    expect(closed.effects).toEqual([]);
    expect(JSON.parse(closed.messages.at(-1).text).outcomes.at(-1).stopReason).toBe('abstained');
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
