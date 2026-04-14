import { describe, expect, it } from 'bun:test';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';

describe('http.util', () => {
  it('validates public URLs', () => {
    const url = HttpValidationService.validateUrl('https://api.example.com/data');
    expect(url.hostname).toBe('api.example.com');
  });

  it('blocks localhost URLs', () => {
    expect(() => HttpValidationService.validateUrl('http://localhost:3000')).toThrow('localhost');
    expect(() => HttpValidationService.validateUrl('http://127.0.0.1:3000')).toThrow('loopback');
  });

  it('blocks private IP ranges', () => {
    expect(() => HttpValidationService.validateUrl('http://10.0.0.1')).toThrow('private');
    expect(() => HttpValidationService.validateUrl('http://192.168.1.1')).toThrow('private');
    expect(() => HttpValidationService.validateUrl('http://172.16.0.1')).toThrow('private');
  });

  it('rejects non-http protocols', () => {
    expect(() => HttpValidationService.validateUrl('file:///etc/passwd')).toThrow('not allowed');
    expect(() => HttpValidationService.validateUrl('ftp://example.com')).toThrow('not allowed');
  });

  it('validates headers', () => {
    expect(() =>
      HttpValidationService.validateHeaders({ 'Content-Type': 'application/json' }),
    ).not.toThrow();
  });

  it('rejects headers with newlines', () => {
    expect(() => HttpValidationService.validateHeaders({ Bad: 'value\ninjection' })).toThrow(
      'newline',
    );
  });

  it('truncates long responses', () => {
    const longText = 'x'.repeat(200000);
    const result = HttpValidationService.truncateResponse(longText);
    expect(result.length).toBeLessThan(200000);
    expect(result).toContain('TRUNCATED');
  });

  it('does not truncate short responses', () => {
    const short = 'short response';
    expect(HttpValidationService.truncateResponse(short)).toBe(short);
  });
});
