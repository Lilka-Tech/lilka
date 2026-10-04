import { expect, it } from 'bun:test';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

it('native memory is ready without an installer, transport or child process', async () => {
  const gateway = new ScopedMemoryMcpGateway(
    { list: async () => ({ total: 0, records: [] }) } as any,
    { status: async () => ({ root: '/memory/user', enabled: true, pending: 0, errors: [], conflicts: [] }) } as any,
    new MemoryMcpToolPolicyService(),
    { migrate: async () => ({ conflicts: 0 }) } as any,
  );
  const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'account' } };
  expect((await gateway.status(input)).status).toBe('ready');
  expect((await gateway.status(input)).runtimeVersion).toBe('native-1');
  const catalog = await gateway.listTools({ ...input, access: ['read'] });
  expect(catalog.map((tool) => tool.name)).toContain('memory_read_page');
  expect(catalog.every((tool) => tool.access === 'read')).toBe(true);
  await gateway.disconnect('anything');
  expect(await gateway.hasStore(input)).toBe(false);
});

it('disabled Harness projection does not disable native SQLite tools', async () => {
  const gateway = new ScopedMemoryMcpGateway(
    { list: async () => ({ total: 1, records: [] }) } as any,
    { status: async () => ({ root: null, enabled: false, pending: 1, errors: [], conflicts: [] }) } as any,
    new MemoryMcpToolPolicyService(),
    { migrate: async () => ({ conflicts: 0 }) } as any,
  );
  const input = {
    backend: MemoryBackendKind.OPERATIONAL,
    scope: { type: MemoryStoreScopeType.PROJECT, id: 'project' },
    project: { id: 'project', harnessSharingEnabled: false },
  };
  expect((await gateway.status(input)).status).toBe('ready');
  expect((await gateway.status(input)).wikiRoot).toBeNull();
  expect(await gateway.hasStore(input)).toBe(true);
});
