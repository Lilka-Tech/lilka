import { describe, expect, it } from 'bun:test';
import { CreateAgencySchema } from '@/server/lilka/agencies/domain/dtos/agency.dto';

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
});
