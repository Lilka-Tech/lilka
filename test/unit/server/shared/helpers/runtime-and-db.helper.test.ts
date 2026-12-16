import { describe, expect, it, mock } from 'bun:test';
import { postgresSslOptions } from '@/server/shared/database/postgres-ssl.helper';
import { type CreateNestAppCorsOptions, CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { isUniqueViolation } from '@/server/shared/helpers/unique-violation.helper';

describe('CreateNestAppHelper.configureCors', () => {
  type EnableCors = (options: Record<string, unknown>) => void;

  function configure(option: CreateNestAppCorsOptions | false | undefined): ReturnType<typeof mock<EnableCors>> {
    const enableCors = mock<EnableCors>(() => {});
    const helper = CreateNestAppHelper as unknown as { configureCors: (app: unknown, option: CreateNestAppCorsOptions | false | undefined) => void };
    helper.configureCors({ enableCors }, option);
    return enableCors;
  }

  it('skips CORS when disabled, reflects origin without credentials by default, and honors explicit options', () => {
    expect(configure(false)).not.toHaveBeenCalled();
    expect(configure(undefined)).toHaveBeenCalledWith({
      origin: true,
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
      credentials: false,
    });
    const origin = () => true;
    expect(configure({ origin, credentials: true })).toHaveBeenCalledWith({
      origin,
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
      credentials: true,
    });
  });
});

describe('lazyModule', () => {
  it('shares one load across concurrent callers and reuses the result', async () => {
    let calls = 0;
    const load = lazyModule(async () => ({ call: ++calls }));
    const [first, second] = await Promise.all([load(), load()]);
    expect(first).toBe(second);
    expect(await load()).toBe(first);
    expect(calls).toBe(1);
  });

  it('clears a rejected load so the next call can retry', async () => {
    let calls = 0;
    const load = lazyModule(async () => {
      calls += 1;
      if (calls === 1) throw new Error('temporary');
      return 'ready';
    });
    await expect(load()).rejects.toThrow('temporary');
    await expect(load()).resolves.toBe('ready');
    expect(calls).toBe(2);
  });
});

describe('postgresSslOptions & isUniqueViolation', () => {
  it('disables TLS unless requested, verifies certs by default, and supports explicit dev opt-out', () => {
    expect(postgresSslOptions({})).toBeUndefined();
    expect(postgresSslOptions({ DATABASE_SSL: 'false' })).toBeUndefined();
    expect(postgresSslOptions({ DATABASE_SSL: 'true' })).toEqual({ rejectUnauthorized: true });
    expect(postgresSslOptions({ DATABASE_SSL: 'true', DATABASE_SSL_REJECT_UNAUTHORIZED: 'false' })).toEqual({
      rejectUnauthorized: false,
    });
  });

  it('recognizes PostgreSQL and SQLite unique violations and ignores unrelated errors', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
    expect(isUniqueViolation({ code: 'SQLITE_CONSTRAINT_UNIQUE' })).toBe(true);
    expect(isUniqueViolation({ code: 'SQLITE_CONSTRAINT' })).toBe(false);
    expect(isUniqueViolation({ driverError: { code: '23505' } })).toBe(true);
    expect(isUniqueViolation(new Error('UNIQUE constraint failed: marketplace_listing.artifactRef'))).toBe(true);
    expect(isUniqueViolation(new Error('duplicate key value violates unique constraint'))).toBe(true);
    expect(isUniqueViolation(new Error('connection refused'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation('23505')).toBe(false);
  });
});
