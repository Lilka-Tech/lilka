import { expect, spyOn, test } from 'bun:test';
import { eventually } from '../../e2e/sharing/client.mjs';

test('sharing convergence accepts only observations completed before its deadline', async () => {
  let now = 0;
  const clock = spyOn(Date, 'now').mockImplementation(() => now);
  try {
    const result = await eventually(
      'before deadline',
      async () => {
        now = 9;
        return 'observed';
      },
      () => true,
      10,
    );
    expect(result).toBe('observed');
  } finally {
    clock.mockRestore();
  }
});

for (const completedAt of [10, 30]) {
  test(`sharing convergence rejects a successful observation completed at ${completedAt}ms with a 10ms budget`, async () => {
    let now = 0;
    const clock = spyOn(Date, 'now').mockImplementation(() => now);
    try {
      await expect(
        eventually(
          'B sees agent X',
          async () => {
            now = completedAt;
            return { id: 'agent-X' };
          },
          () => true,
          10,
        ),
      ).rejects.toThrow('B sees agent X: did not converge within 10ms; observed={"id":"agent-X"}');
    } finally {
      clock.mockRestore();
    }
  });
}

test('sharing sampling never sleeps beyond the remaining convergence budget', async () => {
  let now = 0;
  let observations = 0;
  const clock = spyOn(Date, 'now').mockImplementation(() => now);
  const sleep = spyOn(Bun, 'sleep').mockImplementation(async (duration) => {
    now += Number(duration);
  });
  try {
    await expect(
      eventually(
        'B waits for agent X',
        async () => {
          observations++;
          now += 3;
          return [];
        },
        () => false,
        10,
      ),
    ).rejects.toThrow('B waits for agent X: did not converge within 10ms; observed=[]');
    expect(observations).toBe(1);
    expect(sleep).toHaveBeenCalledWith(7);
    expect(now).toBe(10);
  } finally {
    sleep.mockRestore();
    clock.mockRestore();
  }
});
