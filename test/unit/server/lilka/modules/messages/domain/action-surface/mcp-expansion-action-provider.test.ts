import { describe, expect, it } from 'bun:test';
import { McpActionSurfaceExpansionSchema } from '@/server/lilka/mcps/domain/schemas/mcp-action-surface-expansion.schema';
import { McpExpansionActionProvider } from '@/server/lilka/messages/domain/action-surface/mcp-expansion-action-provider';
import { mcpExpansionProviderId } from '@/server/lilka/messages/domain/action-surface/mcp-expansion-materialize';
import type { ActionCandidate } from '@/server/shared/types/action-surface';

describe('McpExpansionActionProvider', () => {
  const mcpId = '11111111-1111-4111-8111-111111111111';
  const expansion = McpActionSurfaceExpansionSchema.parse({
    expansionId: 'files',
    listTool: 'list_files',
    itemsPath: '$.files',
    materialize: {
      label: 'Read {item.path}',
      description: '{item.path}',
      fixedArgs: { name: 'read_file', args: { path: '{item.path}' } },
    },
    actions: [{ actionId: 'read', executeTool: 'execute_mcp' }],
  });
  const binding = { mcpId, mcpName: 'fixture-mcp', expansion };
  const providerId = mcpExpansionProviderId(mcpId, 'files');
  const readPolicy = { risk: 'low' as const, requiresApproval: false, reversible: true, allowed: true };

  const listEffect = (): ActionCandidate => ({
    id: `${providerId}:list`,
    providerId,
    label: 'list',
    description: '',
    toolName: 'execute_mcp',
    fixedArgs: { name: 'list_files', args: {} },
    generatedFields: {},
    policy: readPolicy,
  });

  it('ingests list results via acceptResult after execute_mcp', async () => {
    const provider = new McpExpansionActionProvider(binding);
    provider.acceptResult(
      listEffect(),
      { name: 'list_files', args: {} },
      {
        files: [{ path: 'package.json' }, { path: 'pnpm-lock.yaml' }],
      },
    );
    const actions = await provider.discover({
      maxActions: 8,
      tools: { execute_mcp: { execute: async () => ({}) } },
    } as never);
    expect(actions.map((action) => action.label)).toEqual(['Read package.json', 'Read pnpm-lock.yaml']);
  });

  it('auto-fetches the list on discover and materializes item choices', async () => {
    const provider = new McpExpansionActionProvider(binding);
    const actions = await provider.discover({
      maxActions: 8,
      tools: {
        execute_mcp: {
          execute: async () => ({ files: [{ path: 'README.md' }] }),
        },
      },
    } as never);
    expect(actions.map((action) => action.label)).toEqual(['Read README.md']);
    expect(actions.some((action) => action.id.includes(':discover') || action.id.endsWith(':next-page'))).toBe(false);
  });

  it('follows pagination internally until the cap or no cursor', async () => {
    const paginated = McpActionSurfaceExpansionSchema.parse({
      ...expansion,
      pagination: { cursorArg: 'cursor', nextPath: '$.nextCursor' },
    });
    const provider = new McpExpansionActionProvider({ ...binding, expansion: paginated });
    const calls: Array<Record<string, unknown>> = [];
    const actions = await provider.discover({
      maxActions: 8,
      tools: {
        execute_mcp: {
          execute: async ({ args }: { args: Record<string, unknown> }) => {
            calls.push(args);
            if (!args.cursor) {
              return { files: [{ path: 'a.txt' }], nextCursor: 'page-2' };
            }
            return { files: [{ path: 'b.txt' }], nextCursor: null };
          },
        },
      },
    } as never);
    expect(calls).toEqual([{}, { cursor: 'page-2' }]);
    expect(actions.filter((action) => action.label.startsWith('Read ')).map((action) => action.label)).toEqual(['Read a.txt', 'Read b.txt']);
  });
});
