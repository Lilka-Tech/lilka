import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDuckDuckGoHtml } from '@/server/lilka/tools/outbound/adapters/duckduckgo-html-web-search.adapter';

const fixture = readFileSync(join(import.meta.dir, '../../../../../../fixtures/web-search/duckduckgo-sample.html'), 'utf8');

describe('parseDuckDuckGoHtml', () => {
  it('extracts titles, urls, and snippets from HTML fixture', () => {
    const results = parseDuckDuckGoHtml(fixture, 5);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      rank: 1,
      title: 'First & Result',
      url: 'https://example.com/first',
      snippet: 'Short snippet for the first hit.',
    });
    expect(results[1]?.url).toBe('https://example.com/second');
  });
});
