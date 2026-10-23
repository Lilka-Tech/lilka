import { describe, expect, it } from 'bun:test';
import { HtmlContentExtractorService } from '@/server/lilka/tools/domain/services/html-content-extractor.service';

describe('HtmlContentExtractorService', () => {
  it('extracts title and article text', () => {
    const html = `<!doctype html><html><head><title>Page Title</title></head><body><nav>Skip</nav><article><h1>Hello</h1><p>First paragraph.</p><p>Second paragraph.</p></article></body></html>`;
    const result = new HtmlContentExtractorService().extract(html, 'https://example.com/doc', 10_000);
    expect(result.title).toBe('Page Title');
    expect(result.content).toContain('Hello');
    expect(result.content).toContain('First paragraph.');
    expect(result.truncated).toBe(false);
  });

  it('truncates long content', () => {
    const html = `<html><body><main><p>${'word '.repeat(500)}</p></main></body></html>`;
    const result = new HtmlContentExtractorService().extract(html, 'https://example.com', 200);
    expect(result.truncated).toBe(true);
    expect(result.content).toContain('[TRUNCATED]');
  });
});
