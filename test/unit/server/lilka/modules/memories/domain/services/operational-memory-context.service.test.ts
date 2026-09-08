import { describe, expect, it, mock } from 'bun:test';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';

describe('MemoryContextService dual-memory context', () => {
  it('injects ai-memory only and keeps user and project stores isolated', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const service = new MemoryContextService(
      {
        hasStore: async () => true,
        callTool: mock(async (input: Record<string, unknown>) => {
          calls.push(input);
          return [{ type: 'text', text: JSON.stringify({ operation: input.name }) }];
        }),
      } as any,
      { findOne: async () => ({ id: 'project-1', localFolderPath: '/tmp/project' }) } as any,
    );

    const result = await service.build({ userProfileId: 'user-1', projectId: 'project-1', query: 'architecture' });

    expect(result.userMemory?.profile?.content).toContain('memory_briefing');
    expect(result.projectMemory?.entries[0]?.content).toContain('memory_query');
    expect(calls).toHaveLength(4);
    expect(calls.every((call) => call.backend === 'operational')).toBe(true);
    expect(new Set(calls.map((call: any) => call.scope.id))).toEqual(new Set(['user-1', 'project-1']));
  });

  it('surfaces a degradation signal (without blocking) when the local runtime is unavailable', async () => {
    const service = new MemoryContextService(
      {
        hasStore: async () => true,
        callTool: async () => {
          throw new Error('runtime missing');
        },
      } as any,
      { findOne: async () => null } as any,
    );
    const result = await service.build({ userProfileId: 'user-1', query: 'x' });
    expect(result.warnings).toEqual([{ scopeType: 'user', scopeId: 'user-1', reason: 'runtime missing' }]);
    // No usable content, so the scope is not attached as injectable memory.
    expect(result.userMemory).toBeUndefined();
  });
});

it('omits ai-memory retrieval record IDs from model context without changing page text', async () => {
  const service = new MemoryContextService(
    {
      hasStore: async () => true,
      callTool: async (input: any) => [
        {
          type: 'text',
          text: JSON.stringify(
            input.name === 'memory_query'
              ? {
                  hits: [
                    { id: 'internal-record-731', path: 'rules/color', title: 'Color', snippet: 'Use PROJECT_GREEN_842; preserve literal reference ref-123.' },
                  ],
                }
              : { counts: { pages_latest: 1 } },
          ),
        },
      ],
    } as any,
    { findOne: async () => ({ id: 'project-1', localFolderPath: '/tmp/project' }) } as any,
  );
  const result = await service.build({ projectId: 'project-1', query: 'color' });
  const content = result.projectMemory?.entries[0]?.content;
  expect(content).not.toContain('internal-record-731');
  expect(content).toContain('PROJECT_GREEN_842');
  expect(content).toContain('ref-123');
  expect(content).toContain('rules/color');
});

it('does not initialize an absent store merely to build automatic conversation context', async () => {
  let calls = 0;
  const service = new MemoryContextService(
    {
      hasStore: async () => false,
      callTool: async () => {
        calls++;
        return [{ type: 'text', text: 'unexpected initialization' }];
      },
    } as any,
    { findOne: async () => ({ id: 'project-1', localFolderPath: '/tmp/project' }) } as any,
  );
  expect(await service.build({ userProfileId: 'user-1', projectId: 'project-1', query: 'hello' })).toEqual({});
  expect(calls).toBe(0);
});
