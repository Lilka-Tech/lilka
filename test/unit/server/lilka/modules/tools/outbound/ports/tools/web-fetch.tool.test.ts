import { describe, expect, it } from 'bun:test';
import { WebFetchService } from '@/server/lilka/tools/application/services/web-fetch.service';
import { WebFetchToolsProvider } from '@/server/lilka/tools/outbound/tools/system/general/web-fetch.tools';

describe('WebFetchToolsProvider', () => {
  it('registers web_fetch as read-only system tool', () => {
    const service = { fetch: async () => 'ok' } as unknown as WebFetchService;
    const tools = new WebFetchToolsProvider(service).build();
    expect(tools.web_fetch).toBeDefined();
    expect(tools.web_fetch.readOnly).toBe(true);
    expect(tools.web_fetch.group).toBe('system');
    expect((tools.web_fetch.parametersSchema as { required: string[] }).required).toContain('url');
  });
});
