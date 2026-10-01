import { expect, it } from 'bun:test';
import type { ActionSurfaceRuntime } from '@/server/lilka/messages/domain/action-surface/action-surface-runtime';
import { AcpActionSurfaceSession } from '@/server/lilka/messages/outbound/adapters/acp-action-surface-session';

it('rejects concurrent choice effects and stops advertising after the step budget', async () => {
  let release!: () => void;
  let effects = 0;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const runtime = {
    trace: [],
    discover: async () => ({ version: 1, observations: [], actions: [{ id: 'run', label: 'Run', generatedFields: {} }] }),
    execute: async () => {
      effects++;
      await waiting;
      return { success: true };
    },
  } as unknown as ActionSurfaceRuntime;
  const session = new AcpActionSurfaceSession(runtime, undefined, 1);
  await session.tools();
  const first = session.submit('choice', { choice: 'run' });
  await Promise.resolve();
  await expect(session.submit('choice', { choice: 'run' })).rejects.toThrow('ACTION_EXECUTION_IN_PROGRESS');
  release();
  await first;
  expect(effects).toBe(1);
  expect(await session.tools()).toEqual([]);
  await expect(session.submit('choice', { choice: 'run' })).rejects.toThrow('ACTION_STEP_LIMIT');
});

it('does not advertise an empty enum when no authorized action is available', async () => {
  const runtime = { trace: [], discover: async () => ({ version: 1, observations: [], actions: [] }) } as unknown as ActionSurfaceRuntime;
  expect(await new AcpActionSurfaceSession(runtime).tools()).toEqual([]);
});
