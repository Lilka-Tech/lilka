import { expect, it } from 'bun:test';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { MemoryTools } from '@/server/lilka/tools/outbound/tools/lilka/memory.tools';

const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'owner' } };
const gateway = () => new ScopedMemoryMcpGateway({} as any, {} as any, new MemoryMcpToolPolicyService(), {} as any);

it('rejects unsafe native paths before creating a curatorial write intent', async () => {
  const service = gateway();
  for (const path of ['../private.md', 'root.md', '/private.md', 'facts/../private.md', 'facts\\private.md'])
    await expect(service.validateWrite({ ...input, name: 'memory_write_page', args: { path, body: 'Fact', expectedRevision: 0 } })).rejects.toThrow(
      'unsafe document path',
    );
  await service.validateWrite({ ...input, name: 'memory_write_page', args: { path: 'facts/evidence.md', body: 'Fact', expectedRevision: 0 } });
});
it('validates native revisions and read identifiers without dispatching data reads', async () => {
  const service = gateway();
  await expect(service.validateWrite({ ...input, name: 'memory_write_page', args: { path: 'memory.md', body: 'Fact' } })).rejects.toThrow('arguments');
  await expect(service.validateRead({ ...input, name: 'memory_query' })).rejects.toThrow('arguments');
  await expect(service.validateRead({ ...input, name: 'memory_read_page', args: { query: 'Fact' } })).rejects.toThrow('arguments');
  await service.validateRead({ ...input, name: 'memory_read_page', args: { path: 'memory.md' } });
  await service.validateRead({ ...input, name: 'memory_query', args: { query: 'Fact' } });
});
it('rejects caller-controlled scope arguments instead of silently widening the native target', async () => {
  const service = gateway();
  await expect(
    service.validateWrite({ ...input, name: 'memory_write_page', args: { path: 'memory.md', body: 'Fact', expectedRevision: 0, scope: 'foreign' } }),
  ).rejects.toThrow('arguments');
});
it('returns safe corrective guidance when a model routes a write through a curatorial read tool', async () => {
  const tools = Object.create(MemoryTools.prototype);
  tools.scopeSchema = { type: 'object', properties: {} };
  tools.resolveTarget = async () => ({ privateEvidence: true, scope: { type: 'user', id: 'owner' } });
  tools.curationSources = { recordProviderReadFailure: async () => {} };
  const service = gateway();
  tools.gateway = service;
  const definition = tools.callDefinition('read_operational_memory', 'operational', 'read');
  await expect(definition.execute({ scopeType: 'user', __activeTaskId: 'task', operation: 'memory_write_page' })).rejects.toThrow(
    'a read tool cannot execute writes',
  );
  try {
    await definition.execute({ scopeType: 'user', __activeTaskId: 'task', operation: 'PRIVATE_SECRET_MARKER' });
  } catch (error) {
    expect(String(error)).not.toContain('PRIVATE_SECRET_MARKER');
  }
});
