import { describe, expect, it } from 'bun:test';
import { MemoryBackendKind } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';

describe('MemoryMcpToolPolicyService', () => {
  const policy = new MemoryMcpToolPolicyService();

  it('separates operational reads and writes', () => {
    expect(policy.classify(MemoryBackendKind.OPERATIONAL, 'memory_briefing')).toBe('read');
    expect(policy.classify(MemoryBackendKind.OPERATIONAL, 'memory_write_page')).toBe('write');
  });

  it('separates investigative reads and writes', () => {
    expect(policy.classify(MemoryBackendKind.INVESTIGATIVE, 'mempalace_search')).toBe('read');
    expect(policy.classify(MemoryBackendKind.INVESTIGATIVE, 'mempalace_checkpoint')).toBe('write');
  });

  it('blocks hooks, bulk deletion, sync, auto-improvement and unknown tools', () => {
    for (const [backend, name] of [
      [MemoryBackendKind.OPERATIONAL, 'memory_auto_improve'],
      [MemoryBackendKind.OPERATIONAL, 'memory_handoff_begin'],
      [MemoryBackendKind.INVESTIGATIVE, 'mempalace_hook_settings'],
      [MemoryBackendKind.INVESTIGATIVE, 'mempalace_sync'],
      [MemoryBackendKind.INVESTIGATIVE, 'mempalace_delete_by_source'],
      [MemoryBackendKind.INVESTIGATIVE, 'future_tool'],
    ] as const) {
      expect(policy.classify(backend, name)).toBeNull();
    }
  });

  it('requires separate maintenance authority for targeted deletion and hides it from agents', () => {
    for (const [backend, name] of [
      [MemoryBackendKind.OPERATIONAL, 'memory_delete_page'],
      [MemoryBackendKind.INVESTIGATIVE, 'mempalace_delete_drawer'],
    ] as const) {
      expect(policy.classify(backend, name)).toBe('forget');
      expect(policy.filter(backend, [{ name }], ['read', 'write'])).toEqual([]);
      expect(() => policy.require(backend, name, ['read', 'write'])).toThrow('requires forget access');
      expect(policy.require(backend, name, ['forget'])).toBe('forget');
    }
  });

  it('does not expose write tools to read-only agents', () => {
    expect(policy.filter(MemoryBackendKind.OPERATIONAL, [{ name: 'memory_query' }, { name: 'memory_write_page' }], ['read'])).toEqual([
      { name: 'memory_query' },
    ]);
    expect(() => policy.require(MemoryBackendKind.OPERATIONAL, 'memory_write_page', ['read'])).toThrow('requires write access');
  });
});
