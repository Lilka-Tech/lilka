import { describe, expect, it, mock } from 'bun:test';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';

describe('MemoryCurationAuditService', () => {
  it('rejects writes without immutable trigger provenance', async () => {
    const service = new MemoryCurationAuditService({} as any, { findOne: async () => ({ id: 'task-1', triggerExecution: null }) } as any);
    await expect(service.execute({ taskId: 'task-1', backend: 'operational' as any, scopeType: 'user' as any, operation: 'memory_write_page', write: async () => null })).rejects.toThrow('immutable trigger provenance');
  });

  it('returns the completed result for an identical retry without writing twice', async () => {
    const write = mock(async () => 'new');
    const service = new MemoryCurationAuditService(
      { findOne: async () => ({ status: 'completed', result: 'saved' }) } as any,
      { findOne: async () => ({ id: 'task-1', triggerExecution: { id: 'event-1' } }) } as any,
    );
    const result = await service.execute({ taskId: 'task-1', backend: 'operational' as any, scopeType: 'project' as any, operation: 'memory_write_page', args: { path: 'x' }, write });
    expect(result).toBe('saved');
    expect(write).not.toHaveBeenCalled();
  });
});
