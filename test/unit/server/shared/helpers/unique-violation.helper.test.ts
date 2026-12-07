import { describe, expect, it } from 'bun:test';
import { isUniqueViolation } from '@/server/shared/helpers/unique-violation.helper';

describe('isUniqueViolation', () => {
  it('recognizes PostgreSQL and SQLite unique violations', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
    expect(isUniqueViolation({ code: 'SQLITE_CONSTRAINT_UNIQUE' })).toBe(true);
    expect(isUniqueViolation({ code: 'SQLITE_CONSTRAINT' })).toBe(false);
    expect(isUniqueViolation({ driverError: { code: '23505' } })).toBe(true);
    expect(isUniqueViolation(new Error('UNIQUE constraint failed: marketplace_listing.artifactRef'))).toBe(true);
    expect(isUniqueViolation(new Error('duplicate key value violates unique constraint'))).toBe(true);
  });

  it('does not classify unrelated failures', () => {
    expect(isUniqueViolation(new Error('connection refused'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation('23505')).toBe(false);
  });
});
