import { expect, it } from 'bun:test';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

it('records a real MemPalace unsuccessful response as failed and permits a successful retry', async () => {
  let row: any;
  let calls = 0;
  let successful = false;
  const gateway = new ScopedMemoryMcpGateway({} as any, {} as any, {} as any, new MemoryMcpToolPolicyService());
  (gateway as any).connect = async () => ({
    client: {
      callTool: async () => {
        calls++;
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(successful ? { success: true, drawer_id: 'qa' } : { success: false, error: 'Drawer not found: nonexistent-error-probe-97' }),
            },
          ],
        };
      },
    },
  });
  const audit = new MemoryCurationAuditService(
    {
      findOne: async () => row,
      create: (data: any) => ({ id: 'write-1', ...data }),
      save: async (data: any) => (row = data),
      update: async (_id: any, data: any) => Object.assign(row, data),
    } as any,
    { findOne: async () => ({ id: 'task-1', triggerExecution: { id: 'trigger-1' } }) } as any,
  );
  const input = {
    taskId: 'task-1',
    backend: 'investigative',
    scopeType: 'project',
    operation: 'mempalace_update_drawer',
    args: { drawer_id: 'qa' },
    write: () =>
      gateway.callTool({
        backend: 'investigative',
        scope: { type: 'project', id: 'project-1' },
        access: ['write'],
        name: 'mempalace_update_drawer',
        args: { drawer_id: 'qa' },
      } as any),
  } as any;
  await expect(audit.execute(input)).rejects.toThrow('Drawer not found');
  expect(row.status).toBe('failed');
  successful = true;
  await audit.execute(input);
  expect(row.status).toBe('completed');
  await audit.execute(input);
  expect(calls).toBe(2);
});

it('propagates MCP isError without treating its text as successful memory content', async () => {
  const gateway = new ScopedMemoryMcpGateway({} as any, {} as any, {} as any, new MemoryMcpToolPolicyService());
  (gateway as any).connect = async () => ({
    client: { callTool: async () => ({ isError: true, content: [{ type: 'text', text: 'Read operation rejected' }] }) },
  });
  await expect(
    gateway.callTool({ backend: 'operational', scope: { type: 'user', id: 'user-1' }, access: ['read'], name: 'memory_query', args: { query: 'x' } } as any),
  ).rejects.toThrow('Read operation rejected');
});

it('preserves successful document content that itself contains error-shaped text', async () => {
  const content = [{ type: 'text', text: JSON.stringify({ success: true, content: '{"error":"example from a document"}' }) }];
  const gateway = new ScopedMemoryMcpGateway({} as any, {} as any, {} as any, new MemoryMcpToolPolicyService());
  (gateway as any).connect = async () => ({ client: { callTool: async () => ({ content }) } });
  expect(
    await gateway.callTool({
      backend: 'investigative',
      scope: { type: 'user', id: 'user-1' },
      access: ['read'],
      name: 'mempalace_get_drawer',
      args: { drawer_id: 'qa' },
    } as any),
  ).toBe(content);
});
