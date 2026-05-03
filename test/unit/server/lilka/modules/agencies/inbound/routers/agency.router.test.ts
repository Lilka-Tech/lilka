import { describe, expect, it } from 'bun:test';
import { AgencyFormatter } from '@/server/lilka/agencies/inbound/formatters/agency.formatter';
import { AgencyRouter } from '@/server/lilka/agencies/inbound/routers/agency.router';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const agencyFormatter = new AgencyFormatter();
const domainErrorMapper = new DomainErrorMapper();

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
    overrides.queryAgencies ?? ({ execute: async () => [[], null] } as any),
    overrides.queryAgencyById ?? ({ execute: async () => [null, null] } as any),
    overrides.createAgency ?? ({ execute: async () => [{}, null] } as any),
    overrides.updateAgency ?? ({ execute: async () => [null, null] } as any),
    overrides.deleteAgency ?? ({ execute: async () => [undefined, null] } as any),
    overrides.writeAgencyOutput ?? ({ execute: async () => [undefined, null] } as any),
    agencyFormatter,
    domainErrorMapper,
  );

describe('AgencyRouter', () => {
  it('delegates queryAgencies to use-case', async () => {
    const mockResult = [{ id: '1', name: 'Test' }] as any[];
    const router = buildRouter({
      queryAgencies: { execute: async () => [mockResult, null] },
    });

    const result = await router.queryAgencies();
    expect(result).toEqual(agencyFormatter.toAgencyListResponse(mockResult));
  });

  it('delegates createAgency to use-case', async () => {
    const input = { name: 'New', description: 'desc', outputPath: '/out' };
    const router = buildRouter({
      createAgency: { execute: async (data: any) => [{ ...data, id: '1' }, null] },
    });

    const result = await router.createAgency(input as any);
    expect(result!.name).toBe('New');
  });
});
