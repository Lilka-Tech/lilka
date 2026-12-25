import { describe, expect, it } from 'bun:test';
import { ConflictException } from '@nestjs/common';
import { MemoryReconciliationRequiredError } from '@/server/lilka/memories/domain/services/memory-reconciliation-required.error';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('WorkspaceToolDispatcher', () => {
  it('does not advise changed-argument retries after an unresolved memory write', async () => {
    const dispatcher = new WorkspaceToolDispatcher(
      createPinoLoggerMock() as any,
      {
        values: () => [
          {
            name: 'write_investigative_memory',
            group: 'workspace',
            execute: async () => {
              throw new MemoryReconciliationRequiredError('PRIVATE_PROVIDER_DETAIL');
            },
          },
        ],
      } as any,
    );
    const failure = (await dispatcher.execute('write_investigative_memory', {})) as any;
    expect(failure.success).toBe(false);
    expect(failure.code).toBe('MEMORY_RECONCILIATION_REQUIRED');
    expect(failure.nextStep).toContain('Do not retry or change arguments');
    expect(JSON.stringify(failure)).not.toContain('PRIVATE_PROVIDER_DETAIL');
  });
  it('injects the execution scope into the tool args so project-scoped tools receive __activeProjectId', async () => {
    let received: Record<string, unknown> | undefined;
    const dispatcher = new WorkspaceToolDispatcher(
      createPinoLoggerMock() as any,
      {
        values: () => [
          {
            name: 'list_guides',
            group: 'workspace',
            // Mirrors the real guide tool: it reads the active project from its first argument.
            execute: async (args: Record<string, unknown>) => {
              received = args;
              if (!args.__activeProjectId) throw new Error('Guide discovery requires an active project');
              return [{ id: 'g1' }];
            },
          },
        ],
      } as any,
    );
    const result = await dispatcher.execute('list_guides', {}, undefined, { projectId: 'project-1', agentId: 'agent-1' });
    expect(result).toEqual([{ id: 'g1' }]);
    expect(received?.__activeProjectId).toBe('project-1');
    expect(received?.__activeAgentId).toBe('agent-1');
  });

  it('strips forged scope when the dispatcher has no trusted scope', async () => {
    let received: Record<string, unknown> | undefined;
    const dispatcher = new WorkspaceToolDispatcher(
      createPinoLoggerMock() as any,
      {
        values: () => [
          {
            name: 'scope_probe',
            group: 'workspace',
            execute: async (args: Record<string, unknown>) => {
              received = args;
              return [];
            },
          },
        ],
      } as any,
    );
    await dispatcher.execute('scope_probe', { q: 'x', __activeProjectId: 'forged', __activeAgentId: 'forged' });
    expect(received).toEqual({ q: 'x' });
    await dispatcher.execute('scope_probe', { __activeProjectId: 'forged', __activeAgentId: 'forged' }, undefined, { projectId: 'trusted' });
    expect(received).toEqual({ __activeProjectId: 'trusted' });
  });

  it('leaves args untouched when no execution scope is provided', async () => {
    let received: Record<string, unknown> | undefined;
    const dispatcher = new WorkspaceToolDispatcher(
      createPinoLoggerMock() as any,
      {
        values: () => [
          {
            name: 'list_agencies',
            group: 'workspace',
            execute: async (args: Record<string, unknown>) => {
              received = args;
              return [];
            },
          },
        ],
      } as any,
    );
    await dispatcher.execute('list_agencies', { q: 'x' });
    expect(received).toEqual({ q: 'x' });
    expect('__activeProjectId' in (received ?? {})).toBe(false);
  });

  const mockRegistry = {
    get: (name: string) => {
      if (name === 'list_agencies') {
        return {
          name: 'list_agencies',
          description: 'List agencies',
          group: 'workspace',
          parametersSchema: { type: 'object', properties: {} },
          execute: async () => [{ id: '1', name: 'Agency 1' }],
        };
      }
      if (name === 'create_agent') {
        return {
          name: 'create_agent',
          description: 'Create an agent',
          group: 'workspace',
          parametersSchema: {
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
          },
          execute: async (args: any) => ({ id: '2', name: args.name }),
        };
      }
      return undefined;
    },
    getAll: () => ({
      list_agencies: {
        name: 'list_agencies',
        description: 'List agencies',
        group: 'workspace',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => [{ id: '1', name: 'Agency 1' }],
      },
      create_agent: {
        name: 'create_agent',
        description: 'Create an agent',
        group: 'workspace',
        parametersSchema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
        },
        execute: async (args: any) => ({ id: '2', name: args.name }),
      },
      fail_workspace_tool: {
        name: 'fail_workspace_tool',
        description: 'Fails in workspace',
        group: 'workspace',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          throw new Error('Agency with id a1 not found');
        },
      },
      file_read: {
        name: 'file_read',
        description: 'Read a file',
        group: 'system',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
        },
        execute: async () => 'file content',
      },
    }),
    values: () => Object.values((mockRegistry as any).getAll()),
  } as any;

  const createDispatcher = () => new WorkspaceToolDispatcher(createPinoLoggerMock() as any, mockRegistry);

  it('has() returns true for workspace tools', () => {
    const dispatcher = createDispatcher();
    expect(dispatcher.has('list_agencies')).toBe(true);
    expect(dispatcher.has('create_agent')).toBe(true);
  });

  it('has() returns false for non-workspace tools', () => {
    const dispatcher = createDispatcher();
    expect(dispatcher.has('file_read')).toBe(false);
    expect(dispatcher.has('nonexistent')).toBe(false);
  });

  it('getSchema() returns tool definition for workspace tools', () => {
    const dispatcher = createDispatcher();
    const schema = dispatcher.getSchema('list_agencies');
    expect(schema).toBeDefined();
    expect(schema!.name).toBe('list_agencies');
    expect(schema!.description).toBe('List agencies');
  });

  it('getSchema() returns null for non-workspace tools', () => {
    const dispatcher = createDispatcher();
    expect(dispatcher.getSchema('file_read')).toBeNull();
  });

  it('execute() calls the workspace tool handler', async () => {
    const dispatcher = createDispatcher();
    const result = await dispatcher.execute('list_agencies', {});
    expect(result).toEqual([{ id: '1', name: 'Agency 1' }]);
  });

  it('execute() passes args to the handler', async () => {
    const dispatcher = createDispatcher();
    const result = await dispatcher.execute('create_agent', { name: 'Test Agent' });
    expect(result).toEqual({ id: '2', name: 'Test Agent' });
  });

  it('execute() returns structured failures for workspace tool errors', async () => {
    const dispatcher = createDispatcher();
    const result = (await dispatcher.execute('fail_workspace_tool', {})) as Record<string, unknown>;
    expect(result.success).toBe(false);
    expect(result.error).toBe('Agency with id a1 not found');
    expect(result.code).toBe('WORKSPACE_TOOL_NOT_FOUND');
    expect(typeof result.cause).toBe('string');
    expect(typeof result.nextStep).toBe('string');
  });

  it('execute() throws for non-workspace tools', async () => {
    const dispatcher = createDispatcher();
    expect(() => dispatcher.execute('file_read', {})).toThrow();
  });

  it('preserves structured HttpException response details and message instead of collapsing to "Conflict Exception"', async () => {
    const dispatcher = new WorkspaceToolDispatcher(
      createPinoLoggerMock() as any,
      {
        values: () => [
          {
            name: 'delete_agent',
            group: 'harness-control',
            execute: async () => {
              throw new ConflictException({
                message: 'Agent "Reviewer" cannot be deleted because it is still referenced by: station "Review" (id: step-1)',
                code: 'RESOURCE_IN_USE',
                resourceType: 'agent',
                resourceId: 'agent-1',
                references: [{ type: 'step', id: 'step-1', name: 'Review', agencyId: 'line-1' }],
              });
            },
          },
          {
            name: 'delete_line',
            group: 'harness-control',
            execute: async () => {
              throw new ConflictException({
                code: 'RESOURCE_IN_USE',
                resourceType: 'agency',
                resourceId: 'line-1',
                references: [{ type: 'task', id: 'task-1' }],
              });
            },
          },
        ],
      } as any,
    );

    const agentFailure = (await dispatcher.execute('delete_agent', { id: 'agent-1' })) as any;
    expect(agentFailure.success).toBe(false);
    expect(agentFailure.code).toBe('RESOURCE_IN_USE');
    expect(agentFailure.error).toContain('Reviewer');
    expect(agentFailure.error).toContain('step-1');
    expect(agentFailure.details.references).toEqual([{ type: 'step', id: 'step-1', name: 'Review', agencyId: 'line-1' }]);

    const lineFailure = (await dispatcher.execute('delete_line', { id: 'line-1' })) as any;
    expect(lineFailure.success).toBe(false);
    expect(lineFailure.code).toBe('RESOURCE_IN_USE');
    expect(lineFailure.error).not.toBe('Conflict Exception');
    expect(lineFailure.error).toContain('task (task-1)');
    expect(lineFailure.details.references).toEqual([{ type: 'task', id: 'task-1' }]);
  });
});
