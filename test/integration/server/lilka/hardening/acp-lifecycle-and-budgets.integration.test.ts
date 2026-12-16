import { describe, expect, it, test } from 'bun:test';
import { Test } from '@nestjs/testing';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpSetupBudget } from '@/server/lilka/messages/outbound/adapters/acp-setup-budget';

const logger = { info() {}, debug() {}, warn() {}, error() {} };
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

const spawnChild = (manager: AcpProcessManager, id: string) =>
  manager.spawn({ id, acpCommand: process.execPath } as never, undefined, {
    args: JSON.stringify(['--no-env-file', '-e', "console.log('ready');setInterval(()=>{},1000)"]),
  });

const ready = async (child: ReturnType<typeof spawnChild>) => {
  if (child.child.exitCode !== null) throw Error('OWNED_CHILD_EARLY_EXIT');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('CHILD_READY_TIMEOUT')), 3000);
    child.stdout.once('data', () => {
      clearTimeout(timer);
      resolve();
    });
    child.child.once('error', reject);
  });
};

describe('ACP owned process cap and Nest lifecycle shutdown', () => {
  it('direct budget 8 counts real living children, rejects ninth before spawn and returns to zero', async () => {
    const manager = new AcpProcessManager(logger as never);
    const children: ReturnType<typeof spawnChild>[] = [];
    try {
      for (let i = 0; i < 8; i++) {
        const child = spawnChild(manager, `direct-${i}`);
        children.push(child);
        await ready(child);
      }
      expect(AcpProcessManager.resourceSnapshot()).toMatchObject({ active: 8, limit: 8 });
      expect(() => spawnChild(manager, 'ninth')).toThrow('ACP_PROCESS_CAPACITY');
      expect(AcpProcessManager.resourceSnapshot()).toMatchObject({ active: 8 });
      for (const h of children) expect(h.child.exitCode).toBeNull();
    } finally {
      await Promise.all(children.map((h) => h.terminate!()));
      await manager.onApplicationShutdown();
    }
    expect(AcpProcessManager.resourceSnapshot()).toMatchObject({ active: 0, limit: 8 });
    for (const h of children) expect(() => process.kill(h.child.pid!, 0)).toThrow();
  }, 15000);

  it('Nest close waits real ACP exit AND bridge cleanup', async () => {
    const manager = new AcpProcessManager(logger as never),
      child = spawnChild(manager, 'nest-close');
    await ready(child);
    const bridge = deferred(),
      entered = deferred();
    let settled = false;
    const discovery = { ok: true, configOptions: [], modes: null, availableCommands: [] };
    const warm = new AcpWarmSessionService(
      {
        openConnection: async () => ({ acpProcess: child }),
        toDiscoveryResult: () => discovery,
        closeConnection: async () => {
          entered.resolve();
          await bridge.promise;
          await child.terminate!();
        },
      } as never,
      {
        queryAgentById: async () => ({
          id: '33333333-3333-4333-8333-333333333333',
          acpProvider: { id: 'fixture', command: process.execPath },
        }),
      } as never,
      { resolve: async () => ({ skills: [] }) } as never,
      { getOwnerSelection: async () => null } as never,
      logger as never,
      { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
    );
    const module = await Test.createTestingModule({
      providers: [
        { provide: AcpWarmSessionService, useValue: warm },
        { provide: AcpProcessManager, useValue: manager },
      ],
    }).compile();
    await module.init();
    try {
      const scope = {
        projectId: '11111111-1111-4111-8111-111111111111',
        conversationId: '22222222-2222-4222-8222-222222222222',
        agentId: '33333333-3333-4333-8333-333333333333',
      } as const;
      const snapshot = await warm.ensure(scope);
      await warm.acquire(snapshot.warmSessionId, scope);
      const closing = module.close().finally(() => {
        settled = true;
      });
      await entered.promise;
      await child.terminate!();
      const closedBeforeBridge = await Promise.race([closing.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 500))]);
      expect(closedBeforeBridge).toBe(false);
      expect(settled).toBe(false);
      bridge.resolve();
      await closing;
      expect(child.child.exitCode !== null || child.child.signalCode !== null).toBe(true);
    } finally {
      bridge.resolve();
      await child.terminate!();
      await module.close();
    }
  }, 10000);

  it('Nest shutdown reports a bridge error after manager confirms process cleanup', async () => {
    const manager = new AcpProcessManager(logger as never),
      child = spawnChild(manager, 'bridge-failure');
    await ready(child);
    const discovery = { ok: true, configOptions: [], modes: null, availableCommands: [] };
    const warm = new AcpWarmSessionService(
      {
        openConnection: async () => ({ acpProcess: child }),
        toDiscoveryResult: () => discovery,
        closeConnection: async () => {
          throw Error('SYNTHETIC_BRIDGE_CLOSE_FAILURE');
        },
      } as never,
      {
        queryAgentById: async () => ({
          id: '33333333-3333-4333-8333-333333333333',
          acpProvider: { id: 'fixture', command: process.execPath },
        }),
      } as never,
      { resolve: async () => ({ skills: [] }) } as never,
      { getOwnerSelection: async () => null } as never,
      logger as never,
      { assertAgentPrewarm: async () => {}, assertAgentExecution: async () => {} } as never,
      undefined,
      undefined,
      undefined,
      manager,
    );
    const module = await Test.createTestingModule({
      providers: [
        { provide: AcpWarmSessionService, useValue: warm },
        { provide: AcpProcessManager, useValue: manager },
      ],
    }).compile();
    await module.init();
    try {
      await warm.ensure({
        projectId: '11111111-1111-4111-8111-111111111111',
        conversationId: '22222222-2222-4222-8222-222222222222',
        agentId: '33333333-3333-4333-8333-333333333333',
      });
      await expect(module.close()).rejects.toThrow('ACP process-tree or resource shutdown incomplete');
      expect(child.child.exitCode !== null || child.child.signalCode !== null).toBe(true);
      expect(() => process.kill(child.child.pid!, 0)).toThrow();
      await expect(
        warm.ensure({
          projectId: '11111111-1111-4111-8111-111111111111',
          conversationId: '22222222-2222-4222-8222-222222222222',
          agentId: '33333333-3333-4333-8333-333333333333',
        }),
      ).rejects.toThrow('ACP_WARM_SHUTTING_DOWN');
    } finally {
      await child.terminate!();
      await module.close().catch(() => {});
    }
  }, 10000);

  it('an ensure blocked in metadata cannot create a process after shutdown finishes', async () => {
    const metadata = deferred();
    let opened = 0;
    const warm = new AcpWarmSessionService(
      {
        openConnection: async () => {
          opened++;
          throw Error('POST_SHUTDOWN_SPAWN');
        },
      } as never,
      {
        queryAgentById: async () => {
          await metadata.promise;
          return {
            id: '33333333-3333-4333-8333-333333333333',
            acpProvider: { id: 'fixture', command: process.execPath },
          };
        },
      } as never,
      { resolve: async () => ({ skills: [] }) } as never,
      { getOwnerSelection: async () => null } as never,
      logger as never,
      { assertAgentPrewarm: async () => {} } as never,
    );
    const pending = warm.ensure({
      projectId: '11111111-1111-4111-8111-111111111111',
      conversationId: '22222222-2222-4222-8222-222222222222',
      agentId: '33333333-3333-4333-8333-333333333333',
    });
    const observed = pending.then(
      () => ({ error: null }),
      (error) => ({ error }),
    );
    await warm.onModuleDestroy();
    metadata.resolve();
    const result = await observed;
    expect(result.error?.message).toContain('ACP_WARM_SHUTTING_DOWN');
    expect(opened).toBe(0);
  });
});

describe('ACP setup retry circuit breaker and timeout budgets', () => {
  test('setup retry stops at attempt and total deadline budgets; cancellation fences waiting', async () => {
    const budget = new AcpSetupBudget({ deadlineMs: 1000, delays: [1, 1], failureThreshold: 1, cooldownMs: 10000 });
    let attempts = 0;
    const retryable = () => true;
    await expect(
      budget.run(
        'config1',
        async () => {
          attempts++;
          throw new Error('fixture temporary');
        },
        retryable,
      ),
    ).rejects.toThrow('fixture temporary');
    expect(attempts).toBe(3);
    await expect(
      budget.run(
        'config1',
        async () => {
          attempts++;
          return 'bad';
        },
        retryable,
      ),
    ).rejects.toThrow('ACP_SETUP_CIRCUIT_OPEN');
    expect(attempts).toBe(3);
    expect(await budget.run('config2-credential-revision', async () => 'recovered', retryable)).toBe('recovered');
    const cancel = new AbortController();
    let retryStarted = 0;
    const pending = budget.run(
      'cancel',
      async () => {
        retryStarted++;
        cancel.abort(new Error('fixture cancelled'));
        throw new Error('fixture transient');
      },
      retryable,
      cancel.signal,
    );
    await expect(pending).rejects.toThrow('fixture cancelled');
    expect(retryStarted).toBe(1);
    const deadline = new AcpSetupBudget({ deadlineMs: 5, delays: [100, 100], failureThreshold: 1, cooldownMs: 1000 });
    await expect(
      deadline.run(
        'deadline',
        async () => {
          throw new Error('temporary');
        },
        retryable,
      ),
    ).rejects.toThrow('ACP_SETUP_DEADLINE');
  });

  test('terminal setup error is never retried and successful session has no leftover deadline', async () => {
    const budget = new AcpSetupBudget({ deadlineMs: 5, delays: [1, 1], failureThreshold: 1, cooldownMs: 1000 });
    let attempts = 0;
    await expect(
      budget.run(
        'auth',
        async () => {
          attempts++;
          throw new Error('authentication');
        },
        () => false,
      ),
    ).rejects.toThrow('authentication');
    expect(attempts).toBe(1);
    let setupSignal!: AbortSignal;
    expect(
      await budget.run(
        'ok',
        async (signal) => {
          setupSignal = signal;
          return 'session';
        },
        () => true,
      ),
    ).toBe('session');
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(setupSignal.aborted).toBe(false);
  });

  test('noncooperative setup times out, opens circuit and cleans late success instead of leaking', async () => {
    const budget = new AcpSetupBudget({ deadlineMs: 5, delays: [], failureThreshold: 1, cooldownMs: 1000 });
    let finish!: (value: string) => void;
    let cleaned = '';
    await expect(
      budget.run(
        'hung',
        () =>
          new Promise<string>((resolve) => {
            finish = resolve;
          }),
        () => true,
        undefined,
        undefined,
        async (value) => {
          cleaned = value;
        },
      ),
    ).rejects.toThrow('ACP_SETUP_DEADLINE');
    expect(budget.snapshot().outstanding).toBe(1);
    await expect(
      budget.run(
        'hung',
        async () => 'bad',
        () => true,
      ),
    ).rejects.toThrow('ACP_SETUP_CIRCUIT_OPEN');
    finish('owned-session');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(cleaned).toBe('owned-session');
    expect(budget.snapshot().outstanding).toBe(0);
  });

  test('retained cleanup is single flight, bounded by the operation deadline and refuses new wait chains', async () => {
    const budget = new AcpSetupBudget({ deadlineMs: 5, delays: [], failureThreshold: 1, cooldownMs: 1000 });
    let finish!: (value: string) => void;
    let retry!: () => void;
    let calls = 0;
    await expect(
      budget.run(
        'late-fail',
        () =>
          new Promise<string>((resolve) => {
            finish = resolve;
          }),
        () => false,
        undefined,
        undefined,
        async () => {
          calls++;
          if (calls === 1) throw new Error('fixture close failure');
          await new Promise<void>((resolve) => {
            retry = resolve;
          });
        },
      ),
    ).rejects.toThrow('ACP_SETUP_DEADLINE');
    finish('late');
    await new Promise((resolve) => setTimeout(resolve, 1));
    expect(budget.snapshot().cleanupRequired).toBe(1);
    await expect(
      budget.run(
        'retry',
        async () => 'should not dispatch',
        () => false,
      ),
    ).rejects.toThrow('ACP_SETUP_DEADLINE');
    const rejected = await Promise.allSettled(
      Array.from({ length: 1000 }, () =>
        budget.run(
          'later',
          async () => 'bad',
          () => false,
        ),
      ),
    );
    expect(rejected.every((result) => result.status === 'rejected')).toBe(true);
    expect(calls).toBe(2);
    retry();
    await new Promise((resolve) => setTimeout(resolve, 1));
    expect(budget.snapshot().outstanding).toBe(0);
    expect(
      await budget.run(
        'healthy',
        async () => 'ok',
        () => false,
      ),
    ).toBe('ok');
  });
});
