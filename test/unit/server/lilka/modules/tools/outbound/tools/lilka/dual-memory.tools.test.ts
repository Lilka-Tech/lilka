import { describe, expect, it, mock } from 'bun:test';
import { MemoryTools } from '@/server/lilka/tools/outbound/tools/lilka/memory.tools';

describe('MemoryTools dual MCP boundary', () => {
  it('fixes user identity on the server and separates read from write access', async () => {
    const registered = new Map<string, any>();
    const calls: any[] = [];
    const tools = new MemoryTools(
      { register: (name: string, definition: unknown) => registered.set(name, definition) } as any,
      {
        listTools: async (input: any) => { calls.push(input); return []; },
        callTool: async (input: any) => { calls.push(input); return []; },
      } as any,
      { execute: async () => ({ activeAccountId: 'account-1', localProfileId: 'local-1' }) } as any,
      { execute: async ({ write }: any) => write() } as any,
      { findOne: async () => null } as any,
      { findOne: async () => null } as any,
    );
    tools.registerAll();

    await registered.get('list_operational_memory_tools').execute({ scopeType: 'user' });
    await registered.get('read_operational_memory').execute({ scopeType: 'user', operation: 'memory_status' });
    await registered.get('write_investigative_memory').execute({ scopeType: 'user', operation: 'mempalace_kg_add', arguments: { content: 'fact' } });

    expect(calls[0]).toMatchObject({ backend: 'operational', access: ['read', 'write'], scope: { type: 'user', id: 'account-1' } });
    expect(calls[1]).toMatchObject({ backend: 'operational', access: ['read'], scope: { type: 'user', id: 'account-1' } });
    expect(calls[2]).toMatchObject({ backend: 'investigative', access: ['write'], scope: { type: 'user', id: 'account-1' } });
    expect(registered.has('create_memory')).toBe(false);
  });

  it('reads trigger provenance only from the hidden current task id', async () => {
    const registered = new Map<string, any>();
    const findOne = mock(async ({ where }: any) => ({ id: where.id, triggerExecution: { id: 'event-1', projectId: 'project-1' } }));
    const tools = new MemoryTools(
      { register: (name: string, definition: unknown) => registered.set(name, definition) } as any,
      {} as any, {} as any, {} as any, {} as any, { findOne } as any,
    );
    tools.registerAll();
    const result = await registered.get('read_trigger_source').execute({ __activeTaskId: 'task-1' });
    expect(findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'task-1' } }));
    expect(result.triggerExecution.id).toBe('event-1');
  });
});
