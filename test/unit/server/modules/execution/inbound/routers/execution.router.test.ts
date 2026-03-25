import { describe, expect, it } from 'bun:test';
import { ExecutionRouter } from '@/server/modules/execution/inbound/routers/execution.router';

describe('ExecutionRouter', () => {
  it('delegates queryExecutionHistories to service', async () => {
    const histories = [{ id: '1', type: 'raw' }] as any[];

    const router = new ExecutionRouter({
      queryExecutionHistories: async () => histories,
    } as any);

    const result = await router.queryExecutionHistories({ take: 20, offset: 0 });
    expect(result).toEqual(histories);
  });
});
