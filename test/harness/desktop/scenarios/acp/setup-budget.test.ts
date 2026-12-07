import { expect, test } from 'bun:test';
import { AcpSetupBudget } from '@/server/lilka/messages/outbound/adapters/acp-setup-budget';

test('P04 setup retry stops at attempt and total deadline budgets; cancellation fences waiting', async () => {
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

test('P04 terminal setup error is never retried and successful session has no leftover deadline', async () => {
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

test('P04 noncooperative setup times out, opens circuit and cleans late success instead of leaking', async () => {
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

test('P04 retained cleanup is single flight, bounded by the operation deadline and refuses new wait chains', async () => {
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
