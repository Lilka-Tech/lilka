import { expect, it, mock } from 'bun:test';
import { MemoryProposalTargetService } from '@/server/lilka/improvements/domain/services/memory-proposal-target.service';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';

const projectId = '20000000-0000-4000-8000-000000000001';

it('uses the project inside the query Result when reading the proposal target', async () => {
  const project = { id: projectId, localFolderPath: '/local/project' };
  const callTool = mock(async () => ({ page: { body: 'Existing project memory' } }));
  const service = new MemoryProposalTargetService(
    { execute: async () => [{ project, conversationIds: [] }, null] } as any,
    { withStoreExclusive: async (_target: unknown, operation: () => Promise<unknown>) => operation(), callTool } as any,
  );
  expect((await service.snapshot(projectId, 'facts.md')).body).toBe('Existing project memory');
  expect(callTool).toHaveBeenCalledWith({
    backend: MemoryBackendKind.OPERATIONAL,
    scope: { type: MemoryStoreScopeType.PROJECT, id: projectId },
    project,
    access: ['read'],
    name: 'memory_read_page',
    args: { path: 'facts.md' },
  });
});

it('propagates project lookup errors before accessing any memory store', async () => {
  const failure = new Error('Project lookup failed');
  const withStoreExclusive = mock();
  const service = new MemoryProposalTargetService({ execute: async () => [null, failure] } as any, { withStoreExclusive } as any);
  await expect(service.snapshot(projectId, 'facts.md')).rejects.toBe(failure);
  expect(withStoreExclusive).not.toHaveBeenCalled();
});

it('rejects a missing project before falling through to a different memory store', async () => {
  const withStoreExclusive = mock();
  const service = new MemoryProposalTargetService({ execute: async () => [null, null] } as any, { withStoreExclusive } as any);
  await expect(service.snapshot(projectId, 'facts.md')).rejects.toThrow('Project not found');
  expect(withStoreExclusive).not.toHaveBeenCalled();
});
