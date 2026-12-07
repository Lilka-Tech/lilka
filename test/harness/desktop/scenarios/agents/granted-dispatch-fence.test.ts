import { expect, test } from 'bun:test';
import { admittedLanguageModel, ExecutionAdmission } from '@/server/lilka/messages/domain/services/execution-admission';

// Component contract, not packaged: the public API cannot pause the microtask
// boundary between a grant and provider dispatch. No product test seam is added.
test('SC22 granted lease held before dispatch: abort fences provider and releases only after held owner settles', async () => {
  const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
  const abort = new AbortController();
  let entered!: () => void,
    release!: () => void,
    dispatches = 0;
  const reached = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const model = admittedLanguageModel(
    {
      async doGenerate() {
        dispatches++;
        return 'FORBIDDEN';
      },
    },
    {
      team: 'owned-team',
      provider: 'owned-provider',
      signal: abort.signal,
      beforeDispatch: async () => {
        entered();
        await held;
      },
    },
    admission,
  );
  const operation = model.doGenerate();
  void operation.catch(() => {});
  await reached;
  expect(admission.snapshot().running).toBe(1);
  expect(dispatches).toBe(0);
  abort.abort(new DOMException('Owned cancellation', 'AbortError'));
  await Promise.resolve();
  expect(admission.snapshot().running).toBe(1);
  expect(dispatches).toBe(0);
  release();
  await expect(operation).rejects.toThrow('ADMISSION_CANCELLED');
  expect(dispatches).toBe(0);
  expect(admission.snapshot().running).toBe(0);
  expect(admission.snapshot().queued).toBe(0);
  const next = await admission.acquire({ team: 'other-team', provider: 'owned-provider' });
  expect(admission.snapshot().running).toBe(1);
  await next.release();
  expect(admission.snapshot().running).toBe(0);
});
