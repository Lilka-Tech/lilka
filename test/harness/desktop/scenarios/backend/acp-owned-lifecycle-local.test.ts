/** Process ownership and Nest lifecycle contracts; run inside private H01. */
import { expect, it } from 'bun:test';
import { Test } from '@nestjs/testing';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';

const logger = { info() {}, debug() {}, warn() {}, error() {} };
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};
const spawn = (manager: AcpProcessManager, id: string) =>
  manager.spawn({ id, acpCommand: process.execPath } as never, undefined, {
    args: JSON.stringify(['--no-env-file', '-e', "console.log('ready');setInterval(()=>{},1000)"]),
  });
const ready = async (child: ReturnType<typeof spawn>) => {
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
it('direct budget 8 counts real living children, rejects ninth before spawn and returns to zero', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID) throw Error('H01_REQUIRED');
  const manager = new AcpProcessManager(logger as never);
  const children: ReturnType<typeof spawn>[] = [];
  try {
    for (let i = 0; i < 8; i++) {
      const child = spawn(manager, `direct-${i}`);
      children.push(child);
      await ready(child);
    }
    expect(AcpProcessManager.resourceSnapshot()).toMatchObject({
      active: 8,
      limit: 8,
    });
    expect(() => spawn(manager, 'ninth')).toThrow('ACP_PROCESS_CAPACITY');
    expect(AcpProcessManager.resourceSnapshot()).toMatchObject({ active: 8 });
    for (const h of children) expect(h.child.exitCode).toBeNull();
  } finally {
    await Promise.all(children.map((h) => h.terminate!()));
    await manager.onApplicationShutdown();
  }
  expect(AcpProcessManager.resourceSnapshot()).toMatchObject({
    active: 0,
    limit: 8,
  });
  for (const h of children) expect(() => process.kill(h.child.pid!, 0)).toThrow();
}, 15000);
it('Nest close waits real ACP exit AND bridge cleanup', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID) throw Error('H01_REQUIRED');
  const manager = new AcpProcessManager(logger as never),
    child = spawn(manager, 'nest-close');
  await ready(child);
  const bridge = deferred(),
    entered = deferred();
  let settled = false;
  const discovery = {
    ok: true,
    configOptions: [],
    modes: null,
    availableCommands: [],
  };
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
    {
      assertAgentPrewarm: async () => {},
      assertAgentExecution: async () => {},
    } as never,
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
  if (!process.env.LILKA_HARNESS_RUN_ID) throw Error('H01_REQUIRED');
  const manager = new AcpProcessManager(logger as never),
    child = spawn(manager, 'bridge-failure');
  await ready(child);
  const discovery = {
    ok: true,
    configOptions: [],
    modes: null,
    availableCommands: [],
  };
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
    {
      assertAgentPrewarm: async () => {},
      assertAgentExecution: async () => {},
    } as never,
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
