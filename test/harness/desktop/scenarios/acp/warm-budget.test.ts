import { expect, test } from 'bun:test';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';

const scope = {
  projectId: '10000000-0000-4000-8000-000000000001',
  conversationId: '20000000-0000-4000-8000-000000000001',
  agentId: '30000000-0000-4000-8000-000000000001',
} as const;
function fixture() {
  let opens = 0,
    closes = 0,
    failClose = false;
  const discovery = { ok: true, configOptions: [], modes: null, availableCommands: [] };
  const agent = { id: scope.agentId, resolvedExecutionSequence: ['a', 'b'].map((id) => ({ type: 'acp', id, entity: { id, command: id } })) };
  const service = new AcpWarmSessionService(
    {
      openConnection: async () => {
        opens++;
        await new Promise((resolve) => setTimeout(resolve, 1));
        return {};
      },
      closeConnection: async () => {
        closes++;
        if (failClose) throw new Error('close blocked');
      },
      toDiscoveryResult: () => discovery,
    } as any,
    { queryAgentById: async () => agent } as any,
    { resolve: async () => ({ skills: [] }) } as any,
    { getOwnerSelection: async () => null } as any,
    { info() {}, warn() {} } as any,
    { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as any,
  );
  return {
    service,
    get opens() {
      return opens;
    },
    get closes() {
      return closes;
    },
    set failClose(v: boolean) {
      failClose = v;
    },
  };
}
test('P01 no standby, concurrent same scope reuses, pool cap rejects busy and close failure retains ownership', async () => {
  const f = fixture();
  try {
    const [one, two] = await Promise.all([f.service.ensure(scope), f.service.ensure(scope)]);
    expect(one.warmSessionId).toBe(two.warmSessionId);
    expect(f.opens).toBe(1);
    expect(await f.service.acquireProvider(one.warmSessionId, 'b', scope)).toBeUndefined();
    const sessions = [one];
    for (let i = 2; i <= 4; i++) sessions.push(await f.service.ensure({ ...scope, conversationId: `20000000-0000-4000-8000-${String(i).padStart(12, '0')}` }));
    for (let i = 0; i < 4; i++)
      await f.service.acquire(sessions[i].warmSessionId, { ...scope, conversationId: `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}` });
    await expect(f.service.ensure({ ...scope, conversationId: '20000000-0000-4000-8000-000000000005' })).rejects.toThrow('ACP_WARM_POOL_CAPACITY');
    expect(f.opens).toBe(4);
    await f.service.release(one.warmSessionId);
    expect(f.closes).toBe(0);
    f.failClose = true;
    f.service.releaseAcquire(one.warmSessionId);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(f.service.getSnapshot(one.warmSessionId)).not.toBeNull();
    await expect(f.service.acquire(one.warmSessionId, scope)).rejects.toThrow();
    f.failClose = false;
    await f.service.release(one.warmSessionId);
    expect(f.service.getSnapshot(one.warmSessionId)).toBeNull();
    for (let i = 1; i < 4; i++) {
      f.service.releaseAcquire(sessions[i].warmSessionId);
      await f.service.release(sessions[i].warmSessionId);
    }
  } finally {
    f.failClose = false;
    f.service.onModuleDestroy();
  }
});
