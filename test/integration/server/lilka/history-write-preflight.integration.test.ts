import { expect, it, mock } from 'bun:test';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { MemoryTools } from '@/server/lilka/tools/outbound/tools/lilka/memory.tools';

it('rejects invalid MemPalace drawer names before discovery or write intent', async () => {
  const gateway = Object.create(ScopedMemoryMcpGateway.prototype);
  gateway.policy = new MemoryMcpToolPolicyService();
  gateway.listTools = mock(async () => [{ name: 'mempalace_add_drawer', inputSchema: { type: 'object' } }]);
  const input = { backend: 'investigative', scope: { type: 'user', id: 'owner' }, name: 'mempalace_add_drawer' };
  for (const field of ['wing', 'room']) {
    for (const value of ['_rules', 'trailing_', 'a..b', '../private', '', 'a'.repeat(129)]) {
      await expect(gateway.validateWrite({ ...input, args: { wing: 'personal', room: 'backup', content: 'evidence', [field]: value } })).rejects.toThrow(
        `Invalid memory provider arguments: ${field}`,
      );
    }
  }
  expect(gateway.listTools).not.toHaveBeenCalled();
  for (const value of ['a', 'PB-17', 'Mémoire pessoal', 'a_b', 'a'.repeat(128)]) {
    await gateway.validateWrite({ ...input, args: { wing: value, room: 'backup', content: 'evidence' } });
  }
});

it('returns safe corrective guidance when a model routes a write through the read tool', async () => {
  const tools = Object.create(MemoryTools.prototype);
  tools.scopeSchema = { type: 'object', properties: {} };
  tools.resolveTarget = async () => ({ privateEvidence: true, scope: { type: 'user', id: 'owner' } });
  tools.curationSources = { recordProviderReadFailure: async () => {} };
  const gateway = Object.create(ScopedMemoryMcpGateway.prototype);
  gateway.policy = new MemoryMcpToolPolicyService();
  gateway.connect = mock(async () => {
    throw new Error('must not connect');
  });
  tools.gateway = gateway;
  const definition = tools.callDefinition('read_operational_memory', 'operational', 'read');
  await expect(definition.execute({ scopeType: 'user', __activeTaskId: 'task', operation: 'memory_write_page' })).rejects.toThrow(
    'a read tool cannot execute writes',
  );
  try {
    await definition.execute({ scopeType: 'user', __activeTaskId: 'task', operation: 'PRIVATE_SECRET_MARKER' });
  } catch (error) {
    expect(String(error)).not.toContain('PRIVATE_SECRET_MARKER');
  }
  expect(gateway.connect).not.toHaveBeenCalled();
});

it('validates read arguments against the live operation schema without dispatching a read', async () => {
  const gateway = Object.create(ScopedMemoryMcpGateway.prototype);
  gateway.policy = new MemoryMcpToolPolicyService();
  gateway.listTools = async ({ access }: any) => {
    expect(access).toEqual(['read']);
    return [{ name: 'memory_query', inputSchema: { type: 'object', required: ['query'], properties: { query: { type: 'string' } } } }];
  };
  const input = { backend: 'operational', scope: { type: 'user', id: 'owner' }, name: 'memory_query' };
  await expect(gateway.validateRead(input)).rejects.toThrow('Invalid memory provider arguments');
  await gateway.validateRead({ ...input, args: { query: 'synthetic' } });
});

it('enforces the read-page semantic identifier contract while preserving both lookup modes', async () => {
  const gateway = Object.create(ScopedMemoryMcpGateway.prototype);
  gateway.policy = new MemoryMcpToolPolicyService();
  gateway.listTools = async () => [
    {
      name: 'memory_read_page',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: ['string', 'null'] },
          query: { type: ['string', 'null'] },
        },
      },
    },
  ];
  const input = { backend: 'operational', scope: { type: 'user', id: 'owner' }, name: 'memory_read_page' };
  for (const args of [undefined, {}, { path: null, query: null }, { path: ' ', query: '' }]) {
    await expect(gateway.validateRead({ ...input, args })).rejects.toThrow('nonempty path or query');
  }
  await gateway.validateRead({ ...input, args: { path: 'notes/a.md' } });
  await gateway.validateRead({ ...input, args: { query: 'synthetic' } });
  await gateway.validateRead({ ...input, args: { path: 'notes/a.md', query: 'synthetic' } });
});

it('rejects provider error objects but preserves exact drawer absence for reconciliation', async () => {
  const gateway = Object.create(ScopedMemoryMcpGateway.prototype);
  gateway.policy = { require() {} };
  gateway.withStoreExclusive = async (_input: unknown, work: () => Promise<unknown>) => work();
  let response: any = { error: 'Chroma database missing', details: 'private path' };
  gateway.connect = async () => ({ client: { callTool: async () => ({ content: [{ type: 'text', text: JSON.stringify(response) }] }) } });
  const input = { backend: 'investigative', scope: { type: 'user', id: 'owner' }, access: ['read'], name: 'mempalace_list_wings', args: {} };
  await expect(gateway.callTool(input)).rejects.toThrow('Scoped memory provider returned an error response');
  response = { error: 'Drawer not found: drawer-1' };
  await expect(gateway.callTool(input)).rejects.toThrow('provider returned an error response');
  expect(await gateway.callTool({ ...input, name: 'mempalace_get_drawer', args: { drawer_id: 'drawer-1' } })).toHaveLength(1);
  await expect(gateway.callTool({ ...input, name: 'mempalace_get_drawer', args: { drawer_id: 'other' } })).rejects.toThrow();
});

it('checks normalized provider arguments without issuing a write', async () => {
  const gateway = Object.create(ScopedMemoryMcpGateway.prototype);
  gateway.policy = { require() {} };
  gateway.listTools = async () => [
    {
      name: 'memory_write_page',
      inputSchema: {
        type: 'object',
        required: ['path', 'body'],
        properties: { path: { type: 'string' }, body: { type: 'string' } },
        additionalProperties: false,
      },
    },
  ];
  gateway.callTool = mock(() => {
    throw new Error('Must not dispatch');
  });
  const input = { backend: 'operational', scope: { type: 'user', id: 'owner' }, name: 'memory_write_page' };
  await expect(gateway.validateWrite(input)).rejects.toThrow('Invalid memory provider arguments');
  await expect(gateway.validateWrite({ ...input, args: { path: 'a', body: 123 } })).rejects.toThrow('Invalid memory provider arguments');
  await gateway.validateWrite({ ...input, args: { path: 'a', body: 'private', scope: 'foreign' } });
  const schemas = await gateway.listTools();
  schemas[0].inputSchema.$schema = 'https://json-schema.org/draft/2020-12/schema';
  gateway.listTools = async () => schemas;
  await expect(gateway.validateWrite(input)).rejects.toThrow('Invalid memory provider arguments');
  await gateway.validateWrite({ ...input, args: { path: 'a', body: 'private' } });
  expect(gateway.callTool).not.toHaveBeenCalled();
});

it('records private provider discovery and read failures without returning diagnostics', async () => {
  const tools = Object.create(MemoryTools.prototype);
  tools.curationPolicy = { allowedTools: async () => new Set(['list']) };
  tools.scopeSchema = { type: 'object', properties: {} };
  tools.resolveTarget = async () => ({ privateEvidence: true, scope: { type: 'user', id: 'owner' } });
  const failures: string[] = [];
  tools.curationSources = {
    recordProviderReadFailure: async (task: string) => {
      failures.push(task);
    },
  };
  tools.gateway = {
    validateRead: async () => {},
    listTools: async () => {
      throw new Error('private-path-and-evidence');
    },
    callTool: async () => {
      throw new Error('private-path-and-evidence');
    },
  };
  const input = { __activeTaskId: 'task', scopeType: 'user', operation: 'read' };
  await expect(tools.listDefinition('list', 'investigative').execute(input)).rejects.toThrow('Private curation provider discovery failed');
  await expect(tools.callDefinition('read', 'investigative', 'read').execute(input)).rejects.toThrow('Private curation provider operation failed');
  expect(failures).toEqual(['task', 'task']);
  tools.resolveTarget = async () => ({ scope: { type: 'user', id: 'owner' } });
  await expect(tools.listDefinition('list', 'investigative').execute(input)).rejects.toThrow('private-path-and-evidence');
  expect(failures).toHaveLength(2);
});

it('does not advertise provider write schemas to read-only classification', async () => {
  const tools = Object.create(MemoryTools.prototype);
  tools.scopeSchema = { type: 'object', properties: {} };
  tools.resolveTarget = async () => ({ privateEvidence: true, scope: { type: 'user', id: 'owner' } });
  let canWrite = false;
  tools.curationPolicy = { allowedTools: async () => new Set(['list_operational_memory_tools', ...(canWrite ? ['write_operational_memory'] : [])]) };
  tools.gateway = { listTools: async ({ access }: any) => access.map((kind: string) => ({ name: kind, access: kind })) };
  const definition = tools.listDefinition('list_operational_memory_tools', 'operational');
  expect((await definition.execute({ scopeType: 'user', __activeTaskId: 'task' })).tools.map((tool: any) => tool.name)).toEqual(['read']);
  canWrite = true;
  expect((await definition.execute({ scopeType: 'user', __activeTaskId: 'task' })).tools.map((tool: any) => tool.name)).toEqual(['read', 'write']);
});

it('rechecks write permission after the store wait before creating an audit intent', async () => {
  const tools = Object.create(MemoryTools.prototype);
  tools.scopeSchema = { type: 'object', properties: {} };
  tools.resolveTarget = async () => ({ privateEvidence: true, scope: { type: 'user', id: 'owner' } });
  tools.tasks = { findOne: async () => ({ triggerExecution: { curation: {} } }) };
  tools.curationSources = { assertEvidence: async () => {} };
  let revoked = false;
  tools.curationPolicy = {
    assertDispatch: async () => {
      if (revoked) throw new Error('stage revoked');
    },
  };
  const audit = mock(async () => {});
  tools.audit = { execute: audit };
  tools.gateway = {
    validateWrite: async () => {},
    withStoreExclusive: async (_input: unknown, execute: () => Promise<unknown>) => {
      revoked = true;
      return execute();
    },
  };
  await expect(
    tools.callDefinition('write_operational_memory', 'operational', 'write').execute({
      __activeTaskId: 'task',
      scopeType: 'user',
      operation: 'memory_write_page',
      sourceIds: ['source'],
    }),
  ).rejects.toThrow('stage revoked');
  expect(audit).not.toHaveBeenCalled();
});

it('rejects a queued provider read when the stage changes before provider dispatch', async () => {
  const tools = Object.create(MemoryTools.prototype);
  tools.scopeSchema = { type: 'object', properties: {} };
  tools.resolveTarget = async () => ({ privateEvidence: true, scope: { type: 'user', id: 'owner' } });
  const recordFailure = mock(async () => {}),
    providerRead = mock(async () => []);
  tools.curationSources = { recordProviderReadFailure: recordFailure };
  tools.curationPolicy = {
    assertDispatch: async () => {
      throw new Error('stage revoked');
    },
  };
  tools.gateway = {
    validateRead: async () => {},
    callTool: async (input: any) => {
      await input.beforeCall();
      return providerRead();
    },
  };
  await expect(
    tools.callDefinition('read_operational_memory', 'operational', 'read').execute({
      __activeTaskId: 'task',
      scopeType: 'user',
      operation: 'memory_read_page',
    }),
  ).rejects.toThrow('Private curation provider operation failed');
  expect(providerRead).not.toHaveBeenCalled();
  expect(recordFailure).toHaveBeenCalledWith('task');
});

it('allows an authorized private write through both stage checks and provider dispatch', async () => {
  const tools = Object.create(MemoryTools.prototype);
  tools.scopeSchema = { type: 'object', properties: {} };
  tools.resolveTarget = async () => ({ privateEvidence: true, scope: { type: 'user', id: 'owner' } });
  tools.tasks = { findOne: async () => ({ triggerExecution: { curation: {} } }) };
  tools.curationSources = { assertEvidence: async () => {} };
  const stageChecks = mock(async () => {});
  tools.curationPolicy = { assertDispatch: stageChecks };
  const provider = mock(async () => ({ success: true }));
  tools.gateway = {
    validateWrite: async () => {},
    withStoreExclusive: async (_input: unknown, execute: () => Promise<unknown>) => execute(),
    callTool: async (input: any) => {
      await input.beforeCall();
      return provider();
    },
  };
  const audit = mock(async (input: any) => input.write());
  tools.audit = { execute: audit };
  expect(
    await tools.callDefinition('write_operational_memory', 'operational', 'write').execute({
      __activeTaskId: 'task',
      scopeType: 'user',
      operation: 'memory_write_page',
      sourceIds: ['source'],
    }),
  ).toEqual({ success: true });
  expect(stageChecks).toHaveBeenCalledTimes(2);
  expect(stageChecks).toHaveBeenCalledWith('task', 'write_operational_memory');
  expect(audit).toHaveBeenCalledTimes(1);
  expect(provider).toHaveBeenCalledTimes(1);
});

it('rejects invalid curation input before persisting intent or dispatching provider writes', async () => {
  const registered = new Map<string, any>();
  const principal = '00000000-0000-4000-8000-000000000001';
  let activeAccountId = principal,
    invalid = true;
  const audit = mock(async () => {}),
    callTool = mock(async () => []);
  const tools = new MemoryTools(
    { register: (name: string, tool: unknown) => registered.set(name, tool) } as any,
    {
      validateWrite: async () => {
        if (invalid) throw new Error('Invalid memory provider arguments');
        activeAccountId = '00000000-0000-4000-8000-000000000003';
      },
      callTool,
    } as any,
    { execute: async () => ({ activeAccountId }) } as any,
    { execute: audit } as any,
    {} as any,
    {
      findOne: async () => ({
        triggerExecution: {
          curation: { principalId: principal, target: { type: 'user', id: principal }, batchId: '00000000-0000-4000-8000-000000000002', policyVersion: 1 },
        },
      }),
    } as any,
    { authorize: async () => {}, assertEvidence: async () => {} } as any,
  );
  tools.registerAll();
  await expect(
    registered.get('write_operational_memory').execute({ __activeTaskId: 'task', scopeType: 'user', operation: 'memory_write_page', sourceIds: ['source'] }),
  ).rejects.toThrow('Invalid memory provider arguments');
  expect(audit).not.toHaveBeenCalled();
  expect(callTool).not.toHaveBeenCalled();
  invalid = false;
  await expect(
    registered
      .get('write_operational_memory')
      .execute({ __activeTaskId: 'task', scopeType: 'user', operation: 'memory_write_page', arguments: { path: 'a', body: 'fact' }, sourceIds: ['source'] }),
  ).rejects.toThrow('principal');
  expect(audit).not.toHaveBeenCalled();
  expect(callTool).not.toHaveBeenCalled();
});
