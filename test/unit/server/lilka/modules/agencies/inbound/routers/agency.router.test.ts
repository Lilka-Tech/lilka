import { describe, expect, it } from 'bun:test';
import { AgencyRouter } from '@/server/lilka/agencies/inbound/routers/agency.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

type UseCaseOverrides = {
  queryAgencies?: any;
  queryAgencyById?: any;
  createAgency?: any;
  updateAgency?: any;
  deleteAgency?: any;
  writeAgencyOutput?: any;
};

const buildRouter = (overrides: UseCaseOverrides = {}) =>
  new AgencyRouter(
    createPinoLoggerMock() as any,
    overrides.queryAgencies ?? ({ execute: async () => [] } as any),
    overrides.queryAgencyById ?? ({ execute: async () => null } as any),
    overrides.createAgency ?? ({ execute: async () => ({}) } as any),
    overrides.updateAgency ?? ({ execute: async () => null } as any),
    overrides.deleteAgency ?? ({ execute: async () => undefined } as any),
  );

describe('AgencyRouter', () => {
  it('delegates queryAgencies to use-case', async () => {
    const mockResult = [{ id: '1', name: 'Test' }] as any[];
    const router = buildRouter({
      queryAgencies: { execute: async () => mockResult },
    });

    const result = await router.queryAgencies();
    expect(result).toEqual(mockResult);
  });

  it('delegates createAgency to use-case', async () => {
    const input = { name: 'New', description: 'desc', outputPath: '/out' };
    const router = buildRouter({
      createAgency: { execute: async (data: any) => ({ ...data, id: '1' }) },
    });

    const result = await router.createAgency(input as any);
    expect(result!.name).toBe('New');
  });
});
