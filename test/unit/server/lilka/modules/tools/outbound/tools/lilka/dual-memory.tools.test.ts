import { describe, expect, it, mock } from 'bun:test';
import { MemoryTools } from '@/server/lilka/tools/outbound/tools/lilka/memory.tools';

describe('MemoryTools dual MCP boundary', () => {
  it('returns only an exact permitted operation schema when requested', async () => {
    const registered = new Map<string, any>();
    const catalog = [
      { name: 'memory_write_page', inputSchema: { required: ['path', 'body'] } },
      { name: 'memory_status', inputSchema: { type: 'object' } },
    ];
    const tools = new MemoryTools(
      { register: (name: string, tool: unknown) => registered.set(name, tool) } as any,
      { listTools: async () => catalog } as any,
      { execute: async () => ({ activeAccountId: 'owner' }) } as any,
      {} as any,
      {} as any,
      {} as any,
    );
    tools.registerAll();
    const list = registered.get('list_operational_memory_tools').execute;
    expect((await list({ scopeType: 'user', operation: 'memory_write_page' })).tools).toEqual([catalog[0]]);
    expect((await list({ scopeType: 'user', operation: 'memory_delete_page' })).tools).toEqual([]);
    expect((await list({ scopeType: 'user' })).tools).toEqual(catalog);
    expect(catalog).toHaveLength(2);
  });
  it('rejects scope changes and account switches for immutable curation tasks before accessing providers', async () => {
    const registered = new Map<string, any>();
    const principal = '00000000-0000-4000-8000-000000000001';
    let activeAccountId = principal;
    const callTool = mock(async () => []);
    const tools = new MemoryTools(
      { register: (name: string, definition: unknown) => registered.set(name, definition) } as any,
      { callTool } as any,
      { execute: async () => ({ activeAccountId }) } as any,
      {} as any,
      {} as any,
      {
        findOne: async () => ({
          triggerExecution: {
            curation: {
              principalId: principal,
              target: { type: 'user', id: principal },
              batchId: '00000000-0000-4000-8000-000000000002',
              policyVersion: 1,
            },
          },
        }),
      } as any,
    );
    tools.registerAll();
    const read = registered.get('read_operational_memory').execute;
    await expect(read({ scopeType: 'project', operation: 'memory_status', __activeTaskId: 'task' })).rejects.toThrow('immutable curation authority');
    activeAccountId = 'another-account';
    await expect(read({ scopeType: 'user', operation: 'memory_status', __activeTaskId: 'task' })).rejects.toThrow('principal');
    expect(callTool).not.toHaveBeenCalled();
  });
  it('fixes user identity on the server and separates read from write access', async () => {
    const registered = new Map<string, any>();
    const calls: any[] = [];
    const tools = new MemoryTools(
      { register: (name: string, definition: unknown) => registered.set(name, definition) } as any,
      {
        listTools: async (input: any) => {
          calls.push(input);
          return [];
        },
        callTool: async (input: any) => {
          calls.push(input);
          return [];
        },
      } as any,
      { execute: async () => ({ activeAccountId: 'account-1', localProfileId: 'local-1' }) } as any,
      { execute: async ({ write }: any) => write() } as any,
      { findOne: async () => null } as any,
      { findOne: async () => null } as any,
    );
    tools.registerAll();

    await registered.get('list_operational_memory_tools').execute({ scopeType: 'user' });
    await registered.get('read_operational_memory').execute({ scopeType: 'user', operation: 'memory_status' });
    await registered
      .get('write_operational_memory')
      .execute({ scopeType: 'user', operation: 'memory_write_page', arguments: { path: 'facts.md', body: 'fact' } });

    expect(calls[0]).toMatchObject({ backend: 'operational', access: ['read', 'write'], scope: { type: 'user', id: 'account-1' } });
    expect(calls[1]).toMatchObject({ backend: 'operational', access: ['read'], scope: { type: 'user', id: 'account-1' } });
    expect(calls[2]).toMatchObject({ backend: 'operational', access: ['write'], scope: { type: 'user', id: 'account-1' } });
    expect(registered.has('write_investigative_memory')).toBe(false);
    expect(registered.has('create_memory')).toBe(false);
  });

  it('reads trigger provenance only from the hidden current task id', async () => {
    const registered = new Map<string, any>();
    const findOne = mock(async ({ where }: any) => ({ id: where.id, triggerExecution: { id: 'event-1', projectId: 'project-1' } }));
    const tools = new MemoryTools(
      { register: (name: string, definition: unknown) => registered.set(name, definition) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { findOne } as any,
    );
    tools.registerAll();
    const result = await registered.get('read_trigger_source').execute({ __activeTaskId: 'task-1' });
    expect(findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'task-1' } }));
    expect(result.triggerExecution.id).toBe('event-1');
  });
});
