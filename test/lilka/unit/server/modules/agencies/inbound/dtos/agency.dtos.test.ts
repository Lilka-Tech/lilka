import { describe, expect, it } from 'bun:test';
import {
  CreateAgencySchema,
  ExecuteAgencySchema,
} from '@/server/modules/lilka/agencies/inbound/dtos/agency.dtos';

describe('Agency DTOs', () => {
  it('validates CreateAgencySchema with valid data', () => {
    const result = CreateAgencySchema.safeParse({
      name: 'Test Agency',
      description: 'A test agency',
      outputPath: '/output',
    });
    expect(result.success).toBe(true);
  });

  it('rejects CreateAgencySchema with empty name', () => {
    const result = CreateAgencySchema.safeParse({
      name: '',
      description: 'desc',
      outputPath: '/out',
    });
    expect(result.success).toBe(false);
  });

  it('validates ExecuteAgencySchema with valid data', () => {
    const result = ExecuteAgencySchema.safeParse({
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
      input: 'run this',
    });
    expect(result.success).toBe(true);
  });
});
