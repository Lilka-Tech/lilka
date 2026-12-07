import { expect, test } from 'bun:test';
import { createSubscriptionWireLedger } from './dual-task-observers.mjs';

test('public wire ledger correlates connection and RPC identity and exact scope; close does not remove other observer', () => {
  const ledger = createSubscriptionWireLedger(),
    frame = (id: number, path: string, input: any) => JSON.stringify({ id, method: 'subscription', params: { path, input } });
  ledger.receive('socket', frame(1, 'taskRouter.subscribeAgencyTaskExecutionEvents', { agencyId: 'agency' }));
  ledger.receive('socket', frame(2, 'taskRouter.subscribeTaskExecutionEvents', { taskId: 'task' }));
  ledger.receive('socket', frame(3, 'messageRouter.subscribeTaskMessageStream', { json: { taskId: 'task' } }));
  expect(ledger.count('taskRouter.subscribeAgencyTaskExecutionEvents', 'agency')).toBe(1);
  expect(ledger.count('taskRouter.subscribeTaskExecutionEvents', 'task')).toBe(1);
  expect(ledger.count('messageRouter.subscribeTaskMessageStream', 'foreign')).toBe(0);
  ledger.receive('socket', JSON.stringify({ id: 2, method: 'subscription.stop' }));
  expect(ledger.count('taskRouter.subscribeTaskExecutionEvents', 'task')).toBe(0);
  expect(ledger.count('taskRouter.subscribeAgencyTaskExecutionEvents', 'agency')).toBe(1);
  ledger.receive('other-socket', frame(3, 'messageRouter.subscribeTaskMessageStream', { taskId: 'task' }));
  expect(ledger.count('messageRouter.subscribeTaskMessageStream', 'task')).toBe(2);
});
test('duplicate active RPC identity fails closed instead of overwriting hidden subscription', () => {
  const ledger = createSubscriptionWireLedger(),
    frame = JSON.stringify({ id: 1, method: 'subscription', params: { path: 'messageRouter.subscribeTaskMessageStream', input: { taskId: 'task' } } });
  ledger.receive('socket', frame);
  ledger.receive('socket', frame);
  expect(() => ledger.count('messageRouter.subscribeTaskMessageStream', 'task')).toThrow('DUPLICATE');
});
