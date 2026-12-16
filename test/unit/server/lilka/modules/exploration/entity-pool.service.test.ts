import { describe, expect, test } from 'bun:test';
import { EntityPool, isSecretLikePath, redactSensitiveValue } from '@/server/lilka/exploration/domain/services/entity-pool.service';

describe('EntityPool & redaction', () => {
  test('ingests hints as pinned entities and registers parent directories', () => {
    const pool = new EntityPool();
    pool.ingestHints({
      paths: ['src/payments/checkout.ts'],
      services: ['checkout-api'],
      envs: ['prod'],
      traceIds: ['abc123456789'],
    });

    const paths = pool.list(['path']);
    const dirs = pool.list(['dir']);
    const services = pool.list(['service']);

    expect(paths.map((item) => item.value)).toEqual(['src/payments/checkout.ts']);
    expect(paths[0]?.pinned).toBe(true);
    expect(dirs.map((item) => item.value)).toEqual(['src/payments']);
    expect(services.map((item) => item.value)).toEqual(['checkout-api']);
    expect(pool.stats()).toEqual({ dir: 1, path: 1, trace_id: 1, service: 1, env: 1 });
  });

  test('harvests paths, stack frames, errors, endpoints, and trace IDs from text and structured payloads', () => {
    const pool = new EntityPool();
    pool.harvestFromText('PaymentTimeoutError at processCheckout (src/payments/checkout.ts:142:12) on POST /api/v1/checkout trace_id=trc_99887766', 1);
    pool.harvestFromStructured(
      {
        service: 'billing-worker',
        env: 'prod',
        host: 'ip-10-0-1-5',
        attributes: {
          'dd.trace_id': 'dd_trace_12345678',
          'dd.span_id': 'dd_span_555666',
          'error.kind': 'DatabaseLockError',
          api_key: 'super-secret-value-12345',
        },
      },
      2,
    );

    expect(pool.list(['path']).map((i) => i.value)).toContain('src/payments/checkout.ts');
    expect(pool.list(['error']).map((i) => i.value)).toEqual(expect.arrayContaining(['PaymentTimeoutError', 'DatabaseLockError']));
    expect(pool.list(['endpoint']).map((i) => i.value)).toContain('/api/v1/checkout');
    expect(pool.list(['trace_id']).map((i) => i.value)).toEqual(expect.arrayContaining(['trc_99887766', 'dd_trace_12345678']));
    expect(pool.list(['service']).map((i) => i.value)).toContain('billing-worker');
    // Secret fields are never harvested into the pool
    expect(JSON.stringify(pool.summary())).not.toContain('super-secret-value');
  });

  test('blocks secret file paths and redacts secret keys/tokens', () => {
    const pool = new EntityPool();
    expect(isSecretLikePath('.env')).toBe(true);
    expect(isSecretLikePath('.agents/.env.local')).toBe(true);
    expect(isSecretLikePath('.env.example')).toBe(false);
    expect(pool.add('path', '.agents/.env')).toBe(false);
    expect(pool.add('path', 'src/app.ts')).toBe(true);

    const redacted = redactSensitiveValue({
      authorization: 'Bearer tok_abcdef123456',
      nested: { password: 'secret', message: 'Header Bearer mysecret12345678 failed' },
    }) as Record<string, any>;
    expect(redacted.authorization).toBe('[REDACTED]');
    expect(redacted.nested.password).toBe('[REDACTED]');
    expect(redacted.nested.message).toContain('[REDACTED]');
    expect(redacted.nested.message).not.toContain('mysecret12345678');
  });
});
