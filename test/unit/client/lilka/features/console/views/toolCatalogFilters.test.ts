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

  it('filters runtime discovery tools from the catalog', () => {
    const result = filterConsoleToolCatalog(
      [
        { id: 'native', name: 'file_read', groupId: 'filesystem', group: { id: 'filesystem', slug: 'filesystem' } },
        { id: 'list', name: 'list_tools', groupId: null, group: null },
        { id: 'search', name: 'search_tools', groupId: null, group: null },
        { id: 'execute-tools', name: 'execute_tools', groupId: null, group: null },
        { id: 'execute', name: 'execute_tool', groupId: null, group: null },
        { id: 'legacy-execute', name: 'execute', groupId: null, group: null },
        { id: 'find', name: 'find_mcp', groupId: null, group: null },
        { id: 'exec-mcp', name: 'execute_mcp', groupId: null, group: null },
        { id: 'tool-help', name: 'progressive_tool_instructions', groupId: null, group: null },
      ],
      [],
    );

    expect(result.map((tool) => tool.id)).toEqual(['native']);
  });

  it('filters skill access tools from the catalog', () => {
    const result = filterConsoleToolCatalog(
      [
        { id: 'native', name: 'file_read', groupId: 'filesystem', group: { id: 'filesystem', slug: 'filesystem' } },
        { id: 'search-skills', name: 'search_skills', groupId: null, group: null },
        { id: 'read-skill', name: 'read_skill', groupId: null, group: null },
        { id: 'exec-skill', name: 'execute_skill_script', groupId: null, group: null },
      ],
      [],
    );

    expect(result.map((tool) => tool.id)).toEqual(['native']);
  });

  it('filters instruction-source tools from the catalog', () => {
    const result = filterConsoleToolCatalog(
      [
        { id: 'native', name: 'file_read', groupId: 'filesystem', group: { id: 'filesystem', slug: 'filesystem' } },
        { id: 'skill-help', name: 'progressive_skill_instructions', source: 'instruction', groupId: null, group: null },
      ],
      [],
    );

    expect(result.map((tool) => tool.id)).toEqual(['native']);
  });
});
