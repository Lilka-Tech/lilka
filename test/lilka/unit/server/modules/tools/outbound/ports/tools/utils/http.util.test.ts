import { describe, expect, it } from 'bun:test';
import {
  truncateResponse,
  validateHeaders,
  validateUrl,
} from '@/server/modules/lilka/tools/outbound/ports/tools/utils/http.util';

describe('http.util', () => {
  it('validates public URLs', () => {
    const url = validateUrl('https://api.example.com/data');
    expect(url.hostname).toBe('api.example.com');
  });

  it('blocks localhost URLs', () => {
    expect(() => validateUrl('http://localhost:3000')).toThrow('localhost');
    expect(() => validateUrl('http://127.0.0.1:3000')).toThrow('loopback');
  });

  it('blocks private IP ranges', () => {
    expect(() => validateUrl('http://10.0.0.1')).toThrow('private');
    expect(() => validateUrl('http://192.168.1.1')).toThrow('private');
    expect(() => validateUrl('http://172.16.0.1')).toThrow('private');
  });

  it('rejects non-http protocols', () => {
    expect(() => validateUrl('file:///etc/passwd')).toThrow('not allowed');
    expect(() => validateUrl('ftp://example.com')).toThrow('not allowed');
  });

  it('validates headers', () => {
    expect(() => validateHeaders({ 'Content-Type': 'application/json' })).not.toThrow();
  });

  it('rejects headers with newlines', () => {
    expect(() => validateHeaders({ Bad: 'value\ninjection' })).toThrow('newline');
  });

  it('truncates long responses', () => {
    const longText = 'x'.repeat(200000);
    const result = truncateResponse(longText);
    expect(result.length).toBeLessThan(200000);
    expect(result).toContain('TRUNCATED');
  });

  it('does not truncate short responses', () => {
    const short = 'short response';
    expect(truncateResponse(short)).toBe(short);
  });
});
