import { expect, it, mock } from 'bun:test';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'account' } };
it('propagates native SQLite failure rather than publishing a success acknowledgement', async () => {
  const write = mock(async () => {
    throw new Error('SQLite unavailable');
  });
  const gateway = new ScopedMemoryMcpGateway({ write } as any, {} as any, new MemoryMcpToolPolicyService(), { migrate: async () => ({ conflicts: 0 }) } as any);
  await expect(
    gateway.callTool({ ...input, name: 'memory_write_page', access: ['write'], args: { path: 'memory.md', body: 'Fact', expectedRevision: 0 } }),
  ).rejects.toThrow('SQLite unavailable');
  expect(write).toHaveBeenCalledTimes(1);
});
it('invalid native arguments and disallowed operations never reach persistence', async () => {
  const write = mock(async () => ({}));
  const gateway = new ScopedMemoryMcpGateway({ write } as any, {} as any, new MemoryMcpToolPolicyService(), { migrate: async () => ({ conflicts: 0 }) } as any);
  await expect(
    gateway.callTool({ ...input, name: 'memory_write_page', access: ['read'], args: { path: 'memory.md', body: 'Fact', expectedRevision: 0 } }),
  ).rejects.toThrow('write access');
  await expect(gateway.callTool({ ...input, name: 'memory_write_page', access: ['write'], args: { path: 'memory.md', body: 'Fact' } })).rejects.toThrow(
    'arguments',
  );
  expect(write).not.toHaveBeenCalled();
});
