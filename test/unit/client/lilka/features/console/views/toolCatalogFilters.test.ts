import { describe, expect, it } from 'bun:test';
import { filterConsoleToolCatalog, normalizeMcpToolPrefix } from '@/client/lilka/features/console/views/toolCatalogFilters';

describe('toolCatalogFilters', () => {
  it('normalizes MCP names the same way the registry prefixes MCP tools', () => {
    expect(normalizeMcpToolPrefix('Free Web Search')).toBe('free_web_search');
    expect(normalizeMcpToolPrefix('codex-qa.mcp')).toBe('codex_qa_mcp');
  });

  it('filters ungrouped tools that came from configured MCP servers', () => {
    const result = filterConsoleToolCatalog(
      [
        { id: 'native', name: 'read_file', groupId: 'filesystem', group: { id: 'filesystem', slug: 'filesystem' } },
        { id: 'mcp-fetch', name: 'fetch_fetch', groupId: null, group: null },
        { id: 'mcp-search', name: 'free_web_search_search', groupId: null, group: null },
      ],
      ['fetch', 'free-web-search'],
    );

    expect(result.map((tool) => tool.id)).toEqual(['native']);
  });

  it('keeps grouped workspace tools that mention MCP but are not MCP-provided runtime tools', () => {
    const result = filterConsoleToolCatalog(
      [{ id: 'workspace-mcp', name: 'list_mcps', groupId: 'workspace', group: { id: 'workspace', slug: 'workspace' } }],
      ['list'],
    );

    expect(result.map((tool) => tool.id)).toEqual(['workspace-mcp']);
  });

  it('filters tools explicitly marked as MCP infrastructure', () => {
    const result = filterConsoleToolCatalog(
      [
        { id: 'grouped-mcp', name: 'external_echo', groupId: 'mcp', group: { id: 'mcp', slug: 'mcp' } },
        { id: 'sourced-mcp', name: 'external_search', source: 'mcp', groupId: null, group: null },
        { id: 'dispatch', name: 'execute_mcp', groupId: null, group: null },
      ],
      [],
    );

    expect(result).toEqual([]);
  });
});
