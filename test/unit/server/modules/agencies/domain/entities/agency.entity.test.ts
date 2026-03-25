import { describe, expect, it } from 'bun:test';
import { AgencyEntity } from '@/server/modules/agencies/domain/entities/agency.entity';

describe('AgencyEntity', () => {
  it('can be instantiated', () => {
    const entity = new AgencyEntity();
    expect(entity).toBeInstanceOf(AgencyEntity);
  });
});
