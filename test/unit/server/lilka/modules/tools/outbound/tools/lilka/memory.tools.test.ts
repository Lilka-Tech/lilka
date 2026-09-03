import { describe, expect, it, mock } from 'bun:test';
import { MemoryTools } from '@/server/lilka/tools/outbound/tools/lilka/memory.tools';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

const LOCAL_USER_ID = '550e8400-e29b-41d4-a716-446655440001';
const REMOTE_ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440002';
const SPOOFED_SCOPE_ID = '550e8400-e29b-41d4-a716-446655440003';
const MEMORY_ID = '550e8400-e29b-41d4-a716-446655440004';

function createMemoryTools(activeAccountId: string | null) {
  const registeredTools = new Map<string, { execute: (args: Record<string, unknown>) => Promise<unknown> }>();
  const registry = {
    register: mock((name: string, definition: { execute: (args: Record<string, unknown>) => Promise<unknown> }) => {
      registeredTools.set(name, definition);
    }),
  };
  const createMemoryUseCase = {
    execute: mock(async (input: Record<string, unknown>) => ({ id: MEMORY_ID, ...input })),
  };
  const tools = new MemoryTools(
    registry as any,
    { execute: async () => [] } as any,
    createMemoryUseCase as any,
    { execute: async () => ({}) } as any,
    { execute: async () => [] } as any,
    { execute: async () => ({}) } as any,
    { findMemoryById: async () => null } as any,
    { execute: async () => ({ id: LOCAL_USER_ID, activeAccountId }) } as any,
  );
  tools.registerAll();
  return { registeredTools, createMemoryUseCase };
}

describe('MemoryTools.create_memory private user scope', () => {
  it('uses the stable local desktop principal without requiring cloud sign-in', async () => {
    const { registeredTools, createMemoryUseCase } = createMemoryTools(null);

    const result = await registeredTools.get('create_memory')!.execute({
      title: 'Local preference',
      content: 'Keep private memory local.',
      scopeType: MemoryScopeType.USER,
      scopeId: SPOOFED_SCOPE_ID,
    });

    expect(createMemoryUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeType: MemoryScopeType.USER,
        scopeId: LOCAL_USER_ID,
      }),
    );
    expect(result).toMatchObject({ success: true, entity: 'memory', action: 'created', id: MEMORY_ID });
  });

  it('keeps signed-in accounts isolated from the local desktop principal', async () => {
    const { registeredTools, createMemoryUseCase } = createMemoryTools(REMOTE_ACCOUNT_ID);

    await registeredTools.get('create_memory')!.execute({
      title: 'Account preference',
      content: 'Keep this in the signed-in account partition.',
      scopeType: MemoryScopeType.USER,
      scopeId: SPOOFED_SCOPE_ID,
    });

    expect(createMemoryUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeType: MemoryScopeType.USER,
        scopeId: REMOTE_ACCOUNT_ID,
      }),
    );
  });
});
