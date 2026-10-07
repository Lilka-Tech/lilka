import { describe, expect, it } from 'bun:test';
import { McpActionSurfaceExpansionSchema } from '@/server/lilka/mcps/domain/schemas/mcp-action-surface-expansion.schema';
import {
  extractExpansionItems,
  interpolateExpansionTemplate,
  materializeExpansionActions,
  mcpExpansionProviderId,
} from '@/server/lilka/messages/domain/action-surface/mcp-expansion-materialize';

describe('mcp expansion materialize', () => {
  const expansion = McpActionSurfaceExpansionSchema.parse({
    expansionId: 'issues',
    listTool: 'list_issues',
    itemsPath: '$.items',
    materialize: {
      label: 'Fix {item.title}',
      description: 'Issue #{item.number}',
      fixedArgs: {
        name: 'update_issue',
        args: { number: '{item.number}', title: '{item.title}' },
      },
    },
    actions: [{ actionId: 'update', executeTool: 'execute_mcp' }],
  });

  it('extracts list items from a mock list result using a simple JSONPath', () => {
    const listResult = {
      items: [
        { number: 1, title: 'Alpha' },
        { number: 2, title: 'Beta' },
      ],
    };
    expect(extractExpansionItems(listResult, '$.items')).toHaveLength(2);
    expect(interpolateExpansionTemplate('{item.title}', listResult.items[0])).toBe('Alpha');
  });

  it('materializes execute_mcp actions from discovered items', () => {
    const providerId = mcpExpansionProviderId('11111111-1111-4111-8111-111111111111', 'issues');
    const actions = materializeExpansionActions({
      providerId,
      expansion,
      items: [
        { number: 42, title: 'Bug' },
        { number: 7, title: 'Task' },
      ],
      maxActions: 8,
    });
    expect(actions).toHaveLength(2);
    expect(actions[0]).toMatchObject({
      id: `${providerId}:item:0:update`,
      providerId,
      label: 'Fix Bug',
      description: 'Issue #42',
      toolName: 'execute_mcp',
      fixedArgs: {
        name: 'update_issue',
        args: { number: 42, title: 'Bug' },
      },
    });
  });
});
