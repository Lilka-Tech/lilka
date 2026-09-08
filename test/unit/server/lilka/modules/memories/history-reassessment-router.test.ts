import { expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { HistoryDeletionRouter } from '@/server/lilka/memories/inbound/routers/history-deletion.router';

test('requires explicit model acknowledgement and an owned pending reassessment operation', async () => {
  const id = randomUUID(),
    operationId = randomUUID(),
    batchId = randomUUID();
  let authorized = true;
  let action = 'reassess';
  let state = 'pending';
  const status = mock(async () => {
    if (!authorized) throw new Error('private authorization detail');
    return { id, providerOperations: [{ writeId: operationId, action, state }] };
  });
  const enqueue = mock(async () => ({ id: batchId }));
  const runReassessment = mock(async () => ({ processed: 1 }));
  const router = new HistoryDeletionRouter({ status } as any, {} as any, { enqueue } as any, { runReassessment } as any);
  await expect(router.reassess({ id, operationId, acknowledgeModelProcessing: false } as any)).rejects.toThrow();
  expect(status).not.toHaveBeenCalled();
  expect(enqueue).not.toHaveBeenCalled();
  const input = { id, operationId, acknowledgeModelProcessing: true as const };
  authorized = false;
  await expect(router.reassess(input)).rejects.toMatchObject({ code: 'BAD_REQUEST', cause: undefined });
  await expect(router.reassess(input)).rejects.toThrow('inspect the persisted');
  expect(enqueue).not.toHaveBeenCalled();
  authorized = true;
  await expect(router.reassess({ ...input, operationId: randomUUID() })).rejects.toThrow('inspect the persisted');
  action = 'remove';
  await expect(router.reassess(input)).rejects.toThrow('inspect the persisted');
  action = 'reassess';
  state = 'reassessed';
  await expect(router.reassess(input)).rejects.toThrow('inspect the persisted');
  expect(enqueue).not.toHaveBeenCalled();
  state = 'pending';
  expect(await router.reassess(input)).toEqual({ batchId, processed: 1 });
  expect(enqueue).toHaveBeenCalledWith(id, operationId, { resumeInterrupted: true, authorizeScheduledResume: true });
  expect(runReassessment).toHaveBeenCalledWith(batchId);
});
