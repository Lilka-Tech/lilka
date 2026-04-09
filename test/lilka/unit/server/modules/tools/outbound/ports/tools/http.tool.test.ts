import { describe, expect, it } from 'bun:test';
import { HttpTools } from '@/server/modules/lilka/tools/outbound/seed/tools/general-tools/http.tool';

describe('HttpTools', () => {
  it('has http_request tool', () => {
    expect(HttpTools.http_request).toBeDefined();
    expect(HttpTools.http_request.name).toBe('http_request');
  });

  it('has correct parameter schema', () => {
    const schema = HttpTools.http_request.parametersSchema;
    expect(schema.required).toContain('url');
    expect(schema.properties.method.enum).toContain('GET');
    expect(schema.properties.method.enum).toContain('POST');
  });
});
