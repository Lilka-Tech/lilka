import { describe, expect, test } from 'bun:test';
import type { ExplorationRuntimeContext } from '@/server/lilka/exploration/domain/contracts/exploration-pack.contract';
import type { McpFacetSourceContract, McpFacetToolDescriptor } from '@/server/lilka/exploration/domain/contracts/mcp-facet-source.contract';
import { EntityPool } from '@/server/lilka/exploration/domain/services/entity-pool.service';
import { McpFacetCompilerService } from '@/server/lilka/exploration/domain/services/mcp-facet-compiler.service';
import { DEFAULT_EXPLORATION_BUDGET } from '@/server/shared/types/decision-exploration';

describe('McpFacetCompilerService & DatadogFacetProfile', () => {
  test('strictly blocks mutating MCP tools and admits read-only descriptors', () => {
    expect(McpFacetCompilerService.isReadOnlyMcpTool({ name: 'datadog_search_logs', description: '', parametersSchema: {} })).toBe(true);
    expect(McpFacetCompilerService.isReadOnlyMcpTool({ name: 'datadog_get_trace', description: '', parametersSchema: {} })).toBe(true);
    expect(McpFacetCompilerService.isReadOnlyMcpTool({ name: 'datadog_delete_monitor', description: '', parametersSchema: {} })).toBe(false);
    expect(McpFacetCompilerService.isReadOnlyMcpTool({ name: 'datadog_mute_monitor', description: '', parametersSchema: {} })).toBe(false);
    expect(McpFacetCompilerService.isReadOnlyMcpTool({ name: 'datadog_create_incident', description: '', parametersSchema: {} })).toBe(false);
    expect(McpFacetCompilerService.isReadOnlyMcpTool({ name: 'github_merge_pr', description: '', parametersSchema: {} })).toBe(false);
    expect(McpFacetCompilerService.isReadOnlyMcpTool({ name: 'custom_exec_sql', description: '', parametersSchema: {} })).toBe(false);
  });

  test('compiles Datadog MCP tools with bootstrap catalogs, composed queries, and entity extraction', async () => {
    const compiler = new McpFacetCompilerService();
    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const source: McpFacetSourceContract = {
      listPermittedTools: async () => [],
      executeTool: async (name, args) => {
        calls.push({ name, args });
        if (name === 'dd_list_services') {
          return { data: [{ name: 'checkout-api' }, { name: 'payments-worker' }] };
        }
        if (name === 'dd_search_logs') {
          return {
            logs: [
              {
                id: 'log-1',
                attributes: {
                  service: 'checkout-api',
                  env: 'prod',
                  status: 'error',
                  trace_id: 'trc_dd_42424242',
                  message: 'CheckoutTimeoutError at src/payments/checkout.ts:88',
                  attributes: { 'error.kind': 'CheckoutTimeoutError', resource_name: '/api/v1/checkout' },
                },
              },
            ],
          };
        }
        return {};
      },
    };

    const descriptors: McpFacetToolDescriptor[] = [
      {
        mcpId: 'mcp-dd',
        mcpName: 'datadog',
        name: 'dd_list_services',
        sourceName: 'list_services',
        description: 'List services',
        parametersSchema: { type: 'object', properties: {} },
      },
      {
        mcpId: 'mcp-dd',
        mcpName: 'datadog',
        name: 'dd_search_logs',
        sourceName: 'search_logs',
        description: 'Search logs',
        parametersSchema: {
          type: 'object',
          properties: { query: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, limit: { type: 'integer' } },
          required: ['query'],
        },
      },
      {
        mcpId: 'mcp-dd',
        mcpName: 'datadog',
        name: 'dd_delete_monitor',
        sourceName: 'delete_monitor',
        description: 'Delete monitor',
        parametersSchema: { type: 'object', properties: {} },
      },
      {
        mcpId: 'mcp-gh',
        mcpName: 'github',
        name: 'gh_list_issues',
        sourceName: 'list_issues',
        description: 'List repo issues',
        parametersSchema: {
          type: 'object',
          properties: {
            state: { type: 'string', enum: ['open', 'closed'] },
            limit: { type: 'integer', minimum: 5, maximum: 50 },
          },
        },
      },
    ];

    const pack = compiler.buildPack(source, descriptors);
    const pool = new EntityPool();
    const ctx: ExplorationRuntimeContext = {
      objective: 'Investigate checkout-api 500s',
      workspaceRoot: null,
      projectId: null,
      permittedMcpNames: ['datadog', 'github'],
      entityPool: pool,
      catalogs: new Map(),
      budget: DEFAULT_EXPLORATION_BUDGET,
      beamWidth: 3,
    };

    expect(pack.isAvailable(ctx)).toBe(true);
    const boot = await pack.bootstrapCatalogs?.(ctx);
    expect(boot?.catalogs?.dd_services?.map((o) => o.value)).toEqual(['checkout-api', 'payments-worker']);

    const tools = pack.getTools(ctx);
    const toolIds = tools.map((t) => t.id);
    expect(toolIds).toContain('dd_search_logs');
    expect(toolIds).toContain('mcp_probe_gh_list_issues');
    // Mutating delete_monitor MUST NOT be compiled
    expect(toolIds.some((id) => id.includes('delete_monitor'))).toBe(false);

    const logTool = tools.find((t) => t.id === 'dd_search_logs')!;
    const out = await logTool.execute(
      { service: 'checkout-api', env: 'prod', status: 'error', timeframe: '1h', limit: 25, query: 'service:checkout-api env:prod status:error' },
      ctx,
    );

    expect(out.harvestedEntities?.trace_id).toContain('trc_dd_42424242');
    expect(out.harvestedEntities?.error).toContain('CheckoutTimeoutError');
    expect(out.citations?.[0]?.ref).toBe('datadog:trace:trc_dd_42424242');
    const ddCall = calls.find((c) => c.name === 'dd_search_logs');
    expect(ddCall?.args.query).toBe('service:checkout-api env:prod status:error');
    expect(ddCall?.args.limit).toBe(25);
    expect(typeof ddCall?.args.from).toBe('string');
  });
});
