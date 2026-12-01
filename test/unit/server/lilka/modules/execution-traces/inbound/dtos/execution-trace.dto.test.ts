import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ListExecutionEventsInputSchema, ListExecutionRunsInputSchema } from '@/server/lilka/messages/journal/inbound/dtos/execution-trace.dto';

describe('execution debugger locator contracts', () => {
  it('requires exactly one event locator', () => {
    const projectId = randomUUID();
    expect(ListExecutionEventsInputSchema.safeParse({ projectId }).success).toBe(false);
    expect(ListExecutionEventsInputSchema.safeParse({ projectId, taskId: randomUUID(), executionId: randomUUID() }).success).toBe(false);
    expect(ListExecutionEventsInputSchema.safeParse({ projectId, executionId: randomUUID() }).success).toBe(true);
  });

  it('requires exactly one discovery locator', () => {
    const projectId = randomUUID();
    expect(ListExecutionRunsInputSchema.safeParse({ projectId }).success).toBe(false);
    expect(ListExecutionRunsInputSchema.safeParse({ projectId, taskId: randomUUID(), conversationId: randomUUID() }).success).toBe(false);
    expect(ListExecutionRunsInputSchema.safeParse({ projectId, taskId: randomUUID() }).success).toBe(true);
  });
});
