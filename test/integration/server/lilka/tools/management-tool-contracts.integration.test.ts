import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { DotAgentsCapabilityService } from '@/server/lilka/tools/application/services/dotagents-capability.service';
import { DotAgentsKnowledgeCapabilityService } from '@/server/lilka/tools/application/services/dotagents-knowledge-capability.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DOTAGENTS_SCRIPT_TOOLS } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';

const logger = { debug() {}, info() {}, error() {}, warn() {} } as any;
function registryFixture() {
  const definitions = new Map<string, ToolDefinition>();
  const registry = {
    register: (name: string, definition: ToolDefinition) => {
      if (definitions.has(name)) throw new Error(`Duplicate tool registration: ${name}`);
      definitions.set(name, definition);
    },
    get: (name: string) => definitions.get(name),
    values: () => [...definitions.values()],
  } as any;
  const service = new ToolDiscoveryService(logger, registry, new WorkspaceToolDispatcher(logger, registry), {} as any);
  return { definitions, registry, service };
}
function seedSchema(slug: string) {
  const seed = DOTAGENTS_SCRIPT_TOOLS.find((tool) => tool.slug === slug);
  if (!seed) throw new Error(`Missing DotAgents seed schema for ${slug}`);
  return seed.definition.parameters;
}

describe('Native tool contracts through production discovery', () => {
  it('compiles every seeded DotAgents script tool schema with production dialect handling', async () => {
    const { service } = registryFixture();
    expect(DOTAGENTS_SCRIPT_TOOLS.length).toBeGreaterThanOrEqual(132);
    for (const seed of DOTAGENTS_SCRIPT_TOOLS) {
      const result = await (service as any).validate(seed.slug, seed.definition.parameters, {});
      expect(result.message ?? '').not.toContain('Registered tool schema is invalid');
    }
  });

  it('accepts nested draft2020 references and rejects invalid inputs without invoking effects', async () => {
    const { registry, service } = registryFixture();
    let effects = 0;
    registry.register('nested', {
      name: 'nested',
      group: 'workspace',
      description: 'fixture',
      parametersSchema: {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: { value: { $ref: '#/$defs/value' } },
        $defs: { value: { type: 'integer', minimum: 1 } },
        required: ['value'],
        additionalProperties: false,
      },
      execute: async (input: any) => {
        effects++;
        return input.value;
      },
    });
    expect(await service.execute('nested', { value: 1 }, ['nested'])).toBe(1);
    const rejected = (await service.execute('nested', { value: 0, extra: true }, ['nested'])) as any;
    expect(rejected.code).toBe('TOOL_VALIDATION_ERROR');
    expect(effects).toBe(1);
    registry.register('broken', {
      name: 'broken',
      group: 'workspace',
      description: 'fixture',
      parametersSchema: { type: 'object', properties: { value: { $ref: '#/$defs/missing' } } },
      execute: async () => {
        effects++;
      },
    });
    const broken = (await service.execute('broken', {}, ['broken'])) as any;
    expect(broken.code).toBe('TOOL_VALIDATION_ERROR');
    expect(broken.error).not.toContain('#/$defs/missing');
    expect(effects).toBe(1);
  });

  it('uses trusted project context for Knowledge and rejects invalid search boundaries before embeddings', async () => {
    const { registry, service } = registryFixture();
    const projects: string[] = [];
    let searches = 0;
    let lastQuery = '';
    const labs = {
      execute: async (project: string) => {
        projects.push(project);
        return [];
      },
    };
    const knowledge = new DotAgentsKnowledgeCapabilityService(
      labs as any,
      {} as any,
      {
        execute: async (input: { query: string }) => {
          searches++;
          lastQuery = input.query;
          return [];
        },
      } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { assertLabInProject: async () => undefined } as any,
    ).build() as {
      queryLabs: (projectId: string) => Promise<unknown>;
      search: (input: Record<string, unknown>, projectId: string) => Promise<unknown>;
    };
    registry.register('query_knowledge_labs', {
      name: 'query_knowledge_labs',
      group: 'workspace',
      description: 'query_knowledge_labs',
      parametersSchema: seedSchema('query_knowledge_labs'),
      execute: (_input: any, _signal: any, executionScope: any) => {
        if (!executionScope?.projectId) throw new Error('Knowledge operation requires an active project');
        return knowledge.queryLabs(executionScope.projectId);
      },
    });
    registry.register('search_knowledge', {
      name: 'search_knowledge',
      group: 'workspace',
      description: 'search_knowledge',
      parametersSchema: seedSchema('search_knowledge'),
      execute: (input: any, _signal: any, executionScope: any) => {
        if (!executionScope?.projectId) throw new Error('Knowledge operation requires an active project');
        return knowledge.search(input, executionScope.projectId);
      },
    });
    const scope = { executionScope: { projectId: '10000000-0000-4000-8000-000000000001' } };
    const name = 'query_knowledge_labs';
    await service.execute(name, { projectId: '10000000-0000-4000-8000-000000000002', __activeProjectId: 'forged' }, [name], undefined, [], scope);
    expect(projects).toEqual([scope.executionScope.projectId]);
    const search = 'search_knowledge';
    for (const patch of [{ query: '' }, { query: '   ' }, { limit: 0 }, { limit: 1.5 }, { limit: 51 }]) {
      const result = (await service.execute(
        search,
        { labId: '10000000-0000-4000-8000-000000000003', query: 'valid', ...patch },
        [search],
        undefined,
        [],
        scope,
      )) as any;
      expect(result.code).toBe('TOOL_VALIDATION_ERROR');
    }
    expect(searches).toBe(0);
    for (const limit of [1, 50])
      await service.execute(search, { labId: '10000000-0000-4000-8000-000000000003', query: ' valid ', limit }, [search], undefined, [], scope);
    expect(searches).toBe(2);
    expect(lastQuery).toBe('valid');
    const unscoped = (await service.execute(name, { projectId: 'administrative-explicit' }, [name])) as any;
    expect(unscoped.success).toBe(false);
    expect(projects).toHaveLength(1);
  });
});

it('carries all trusted IDs from the normal chat builder through discovery and dispatcher', async () => {
  const { ToolSetBuilderAdapter } = await import('@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter');
  const { ToolSetBuilderService } = await import('@/server/lilka/messages/domain/services/tool-set-builder.service');
  const { DiscoveryToolSetBuilder } = await import('@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder');
  const { registry, service } = registryFixture();
  registry.register('capture_context', {
    name: 'capture_context',
    group: 'workspace',
    description: 'fixture',
    parametersSchema: { type: 'object', properties: {} },
    execute: async (input: any) => input,
  });
  const background = {} as any;
  const adapter = new ToolSetBuilderAdapter(logger, new ToolSetBuilderService(logger), new DiscoveryToolSetBuilder(logger, service, background), background);
  const tools = await adapter.buildToolSet(
    [{ kind: 'tool', tool: { name: 'capture_context', kind: 'builtin' } }] as any,
    {
      projectId: 'project-A',
      agentId: 'agent-X',
      conversationId: 'conversation-C',
      memoryPrincipal: 'trusted-principal',
      taskContext: { taskId: 'task-T' },
    } as any,
  );
  const output = await (tools.execute_tools as any).execute({
    name: 'capture_context',
    args: {
      __activeProjectId: 'forged-B',
      __activeAgentId: 'forged',
      __activeConversationId: 'forged',
      __activeTaskId: 'forged',
      __activeMemoryPrincipal: 'forged-principal',
    },
  });
  expect(output).toMatchObject({
    __activeProjectId: 'project-A',
    __activeAgentId: 'agent-X',
    __activeConversationId: 'conversation-C',
    __activeTaskId: 'task-T',
    __activeMemoryPrincipal: 'trusted-principal',
  });
});

it('executes the registered user hook schema through discovery and rejects invalid input before settings or writes', async () => {
  const { registry, service } = registryFixture();
  let settingsReads = 0;
  let hookReads = 0;
  const capabilities = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
    hookConfiguration: {
      list: async (actor: string, owner: any) => {
        hookReads++;
        expect(owner).toEqual({ type: 'user', id: actor });
        return [];
      },
    },
    defaultUserSettings: {
      execute: async () => {
        settingsReads++;
        return { id: 'local-user-fixture' };
      },
    },
  }) as DotAgentsCapabilityService;
  const userHooks = capabilities.build(['user_hooks']).user_hooks as { list: () => Promise<unknown[]> };
  registry.register('manage_user_hooks', {
    name: 'manage_user_hooks',
    group: 'workspace',
    description: 'manage_user_hooks',
    parametersSchema: seedSchema('manage_user_hooks'),
    execute: async (input: any) => {
      if (input.operation === 'list') return userHooks.list();
      throw new Error(`Unsupported operation: ${String(input.operation)}`);
    },
  });
  expect(await service.execute('manage_user_hooks', { operation: 'list' }, ['manage_user_hooks'])).toEqual([]);
  expect(settingsReads).toBe(1);
  expect(hookReads).toBe(1);
  const invalid = (await service.execute('manage_user_hooks', { operation: 'not-valid' }, ['manage_user_hooks'])) as any;
  expect(invalid.code).toBe('TOOL_VALIDATION_ERROR');
  expect(settingsReads).toBe(1);
  expect(hookReads).toBe(1);
});
