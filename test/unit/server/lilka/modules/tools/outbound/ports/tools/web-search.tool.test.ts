import { describe, expect, it } from 'bun:test';
import { WebSearchService } from '@/server/lilka/tools/application/services/web-search.service';
import { WebSearchToolsProvider } from '@/server/lilka/tools/outbound/tools/system/general/web-search.tools';

describe('WebSearchToolsProvider', () => {
  it('registers web_search as read-only system tool', () => {
    const service = {
      search: async () => 'ok',
    } as unknown as WebSearchService;
    const tools = new WebSearchToolsProvider(service).build();
    expect(tools.web_search).toBeDefined();
    expect(tools.web_search.readOnly).toBe(true);
    expect(tools.web_search.group).toBe('system');
    expect((tools.web_search.parametersSchema as { required: string[] }).required).toContain('query');
  });
});
