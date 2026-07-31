import { describe, expect, it } from 'bun:test';
import { TraceRedactionService } from '@/server/lilka/execution-traces/domain/services/trace-redaction.service';

describe('TraceRedactionService', () => {
  const service = new TraceRedactionService();

  it('redacts structured credentials and secret-shaped strings before persistence', () => {
    const result = service.sanitizeRecord({
      authorization: 'Bearer should-not-survive',
      nested: {
        apiKey: 'sk-secret-value-123456789',
        text: 'Authorization: Bearer hidden-token',
        safe: 'lmstudio/qwen',
      },
      env: {
        PUBLIC_NAME: 'also-hidden-conservatively',
        ACCESS_TOKEN: 'hidden',
      },
    });
    const serialized = JSON.stringify(result);

    expect(serialized).not.toContain('should-not-survive');
    expect(serialized).not.toContain('sk-secret-value');
    expect(serialized).not.toContain('hidden-token');
    expect(serialized).not.toContain('also-hidden-conservatively');
    expect(serialized).toContain('lmstudio/qwen');
    expect(serialized).toContain('[REDACTED]');
  });

  it('bounds deep, circular and oversized arbitrary payloads', () => {
    const circular: Record<string, unknown> = { value: 'ok' };
    circular.self = circular;
    const result = service.sanitizeRecord({
      circular,
      large: 'x'.repeat(150_000),
    });
    const serialized = JSON.stringify(result);

    expect(serialized.length).toBeLessThan(25_000);
    expect(serialized).toContain('[TRUNCATED]');
    expect(serialized).toContain('[CIRCULAR]');
    expect(serialized).not.toContain('x'.repeat(30_000));
  });
});
