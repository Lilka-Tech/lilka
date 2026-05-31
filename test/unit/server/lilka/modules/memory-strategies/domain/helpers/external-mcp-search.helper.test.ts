import { describe, expect, it } from 'bun:test';
import { formatExternalMcpSearchSection } from '@/server/lilka/memory-strategies/domain/helpers/external-mcp-search.helper';

describe('formatExternalMcpSearchSection', () => {
  it('formats structured MemPalace search results', () => {
    const section = formatExternalMcpSearchSection('MemPalace', {
      results: [{ text: 'Prefere Bun em scripts.', wing: 'workspace', similarity: 0.88 }],
    });

    expect(section).toContain('Memórias externas (MemPalace)');
    expect(section).toContain('Prefere Bun em scripts');
    expect(section).toContain('[workspace]');
  });

  it('parses MCP text content payloads', () => {
    const section = formatExternalMcpSearchSection('MemPalace', [
      {
        type: 'text',
        text: JSON.stringify({ results: [{ text: 'Usa testes focados.' }] }),
      },
    ]);

    expect(section).toContain('Usa testes focados');
  });
});
