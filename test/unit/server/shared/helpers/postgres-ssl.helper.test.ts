import { describe, expect, it } from 'bun:test';
import { postgresSslOptions } from '@/server/shared/database/postgres-ssl.helper';

describe('postgresSslOptions', () => {
  it('disables TLS unless explicitly requested', () => {
    expect(postgresSslOptions({})).toBeUndefined();
    expect(postgresSslOptions({ DATABASE_SSL: 'false' })).toBeUndefined();
  });

  it('verifies certificates by default', () => {
    expect(postgresSslOptions({ DATABASE_SSL: 'true' })).toEqual({ rejectUnauthorized: true });
  });

  it('only skips verification through the explicit development opt-out', () => {
    expect(postgresSslOptions({ DATABASE_SSL: 'true', DATABASE_SSL_REJECT_UNAUTHORIZED: 'false' })).toEqual({
      rejectUnauthorized: false,
    });
  });
});
