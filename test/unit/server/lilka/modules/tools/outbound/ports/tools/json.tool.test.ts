import { describe, expect, it } from 'bun:test';
import { JsonTools } from '@/server/lilka/tools/outbound/registry/tools/general-tools/json.tool';

describe('JsonTools', () => {
  it('has json_parse tool', () => {
    expect(JsonTools.json_parse).toBeDefined();
    expect(JsonTools.json_parse.name).toBe('json_parse');
  });

  it('parses JSON correctly', async () => {
    const result = await JsonTools.json_parse.execute!({ json: '{"key": "value"}' });
    expect(result).toEqual({ key: 'value' });
  });
});
