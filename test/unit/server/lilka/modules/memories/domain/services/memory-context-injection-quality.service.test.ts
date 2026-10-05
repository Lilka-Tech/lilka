import { describe, expect, it } from 'bun:test';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { renderMemoryScopeInstructions } from '@/server/lilka/memories/domain/services/memory-context.types';

describe('explicit memory hook retrieval', () => {
  it('queries secondary documents only when a hook requests it, independently from the principal toggle', async () => {
    const calls: any[] = [];
    const retrieve = async (input: any, options: any) => {
      calls.push({ input, options });
      return { records: [{ id: 'internal-id', path: 'rules/color.md', title: 'Color', body: 'Keep literal reference ref-123 and PROJECT_GREEN.' }] };
    };
    const service = new MemoryContextService(
      {
        readInjection: async () => false,
        read: async () => {
          throw new Error('Principal must not be read');
        },
        search: async (input: any, options: any) => {
          calls.push({ input, options });
          return {
            records: [
              { id: 'internal-main', path: 'memory.md', body: 'Do not inject' },
              { id: 'internal-id', path: 'rules/color.md', title: 'Color', body: 'Keep literal reference ref-123 and PROJECT_GREEN.' },
            ],
            total: 2,
          };
        },
      } as any,
      { findOneBy: async () => ({ id: 'project', injectMemoryContext: false }) } as any,
      { execute: async () => ({ id: 'local', activeAccountId: 'user' }) } as any,
      { principalConfiguration: async () => ({ pending: false, disabledAgents: [] }), migrate: async () => ({ conflicts: 0 }) } as any,
      undefined,
      { retrieve } as any,
    );
    const result = await service.build({ userProfileId: 'user', projectId: 'project', query: 'color', retrieval: true });
    expect(calls).toHaveLength(2);
    expect(calls[0].options).toEqual({ query: 'color' });
    expect(result.userMemory?.profile).toBeUndefined();
    expect(result.userMemory?.entries).toHaveLength(1);
    const instructions = renderMemoryScopeInstructions(result.userMemory!);
    expect(instructions).toContain('ref-123');
    expect(instructions).not.toContain('internal-id');
    expect(instructions).not.toContain('Do not inject');
  });
});
