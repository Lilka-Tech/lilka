import { describe, expect, it } from 'bun:test';
import type { McpTool } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { inferMcpActionSurfaceExpansions } from '@/server/lilka/mcps/domain/services/infer-mcp-action-surface-expansions';

const tool = (name: string, properties: Record<string, unknown> = {}): McpTool =>
  ({
    id: name,
    name,
    description: `${name} tool`,
    parametersSchema: { type: 'object', properties },
  }) as McpTool;

describe('inferMcpActionSurfaceExpansions', () => {
  it('pairs list/search tools with read/get actions', () => {
    const expansions = inferMcpActionSurfaceExpansions([tool('list_repositories'), tool('read_file', { path: { type: 'string' } })]);
    expect(expansions).toHaveLength(1);
    expect(expansions[0]?.listTool).toBe('list_repositories');
    expect(expansions[0]?.materialize.fixedArgs).toEqual({
      name: 'read_file',
      args: { path: '{item.path}' },
    });
  });

  it('infers pagination when the list schema exposes a cursor field', () => {
    const expansions = inferMcpActionSurfaceExpansions([tool('search_issues', { cursor: { type: 'string' } }), tool('get_issue', { id: { type: 'string' } })]);
    expect(expansions[0]?.pagination).toEqual({ cursorArg: 'cursor', nextPath: '$.nextCursor' });
  });

  it('ignores list tools without a matching action tool', () => {
    expect(inferMcpActionSurfaceExpansions([tool('list_only')])).toEqual([]);
  });
});
