import { describe, expect, it, mock } from 'bun:test';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';

describe('MemoryCurationAuditService', () => {
  it('blocks changed arguments in the same unresolved provider store', async () => {
    const write = mock(async () => 'must not run');
    const save = mock(async () => {
      throw new Error('must not persist another intent');
    });
    const queries: any[] = [];
    const service = new MemoryCurationAuditService(
      {
        findOne: async ({ where }: any) => {
          queries.push(where);
          return where.status === 'unknown' ? { id: 'earlier-unknown' } : null;
        },
        save,
      } as any,
      {
        findOne: async () => ({
          id: 'new-task',
          triggerExecution: {
            id: 'trigger',
            curation: {
              batchId: 'new-batch',
              principalId: 'owner',
              target: { type: 'user', id: 'owner' },
            },
          },
        }),
      } as any,
    );
    await expect(
      service.execute({
        taskId: 'new-task',
        backend: 'investigative' as any,
        scopeType: 'user' as any,
        operation: 'mempalace_add_drawer',
        args: { wing: 'different' },
        sourceIds: ['source'],
        write,
      }),
    ).rejects.toThrow('store requires provider reconciliation');
    expect(queries[1]).toEqual({ backend: 'investigative', scopeType: 'user', scopeId: 'owner', status: 'unknown' });
    expect(write).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
  it('does not resurrect a superseded write on retry', async () => {
    const write = mock(async () => 'new');
    const service = new MemoryCurationAuditService(
      { findOne: async () => ({ status: 'completed', result: 'historical', supersededByBatchId: 'reassessment' }) } as any,
      { findOne: async () => ({ id: 'task-1', triggerExecution: { id: 'event-1' } }) } as any,
    );
    await expect(
      service.execute({
        taskId: 'task-1',
        backend: 'operational' as any,
        scopeType: 'user' as any,
        operation: 'memory_write_page',
        args: { path: 'x' },
        write,
      }),
    ).rejects.toThrow('Superseded');
    expect(write).not.toHaveBeenCalled();
  });
  it('rejects writes without immutable trigger provenance', async () => {
    const service = new MemoryCurationAuditService({} as any, { findOne: async () => ({ id: 'task-1', triggerExecution: null }) } as any);
    await expect(
      service.execute({ taskId: 'task-1', backend: 'operational' as any, scopeType: 'user' as any, operation: 'memory_write_page', write: async () => null }),
    ).rejects.toThrow('immutable trigger provenance');
  });

  it('returns the completed result for an identical retry without writing twice', async () => {
    const write = mock(async () => 'new');
    const service = new MemoryCurationAuditService(
      { findOne: async () => ({ status: 'completed', result: 'saved' }) } as any,
      { findOne: async () => ({ id: 'task-1', triggerExecution: { id: 'event-1' } }) } as any,
    );
    const result = await service.execute({
      taskId: 'task-1',
      backend: 'operational' as any,
      scopeType: 'project' as any,
      operation: 'memory_write_page',
      args: { path: 'x' },
      write,
    });
    expect(result).toBe('saved');
    expect(write).not.toHaveBeenCalled();
  });
});
