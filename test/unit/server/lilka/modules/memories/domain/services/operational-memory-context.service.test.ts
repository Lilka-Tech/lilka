import { describe, expect, it, mock } from 'bun:test';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';

describe('MemoryContextService dual-memory context', () => {
  it('injects ai-memory only and keeps user and project stores isolated', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const service = new MemoryContextService(
      { callTool: mock(async (input: Record<string, unknown>) => { calls.push(input); return [{ type: 'text', text: JSON.stringify({ operation: input.name }) }]; }) } as any,
      { findOne: async () => ({ id: 'project-1', localFolderPath: '/tmp/project' }) } as any,
    );

    const result = await service.build({ userProfileId: 'user-1', projectId: 'project-1', query: 'architecture' });

    expect(result.userMemory?.profile?.content).toContain('memory_briefing');
    expect(result.projectMemory?.entries[0]?.content).toContain('memory_query');
    expect(calls).toHaveLength(4);
    expect(calls.every((call) => call.backend === 'operational')).toBe(true);
    expect(new Set(calls.map((call: any) => call.scope.id))).toEqual(new Set(['user-1', 'project-1']));
  });

  it('degrades to empty context when the local runtime is unavailable', async () => {
    const service = new MemoryContextService(
      { callTool: async () => { throw new Error('runtime missing'); } } as any,
      { findOne: async () => null } as any,
    );
    expect(await service.build({ userProfileId: 'user-1', query: 'x' })).toEqual({});
  });
});
