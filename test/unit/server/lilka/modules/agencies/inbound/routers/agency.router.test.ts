import { describe, expect, it } from 'bun:test';
import { AgencyRouter } from '@/server/lilka/agencies/inbound/routers/agency.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

type UseCaseOverrides = {
  queryAgencies?: any;
  queryAgencyById?: any;
  queryAgenciesByIds?: any;
  createAgency?: any;
  updateAgency?: any;
  deleteAgency?: any;
  importMarketplacePackage?: any;
  copyAgencyToProject?: any;
};

const buildRouter = (overrides: UseCaseOverrides = {}) =>
  new AgencyRouter(
    createPinoLoggerMock() as any,
    overrides.queryAgencies ?? ({ execute: async () => [] } as any),
    overrides.queryAgencyById ?? ({ execute: async () => null } as any),
    overrides.queryAgenciesByIds ?? ({ execute: async () => [] } as any),
    overrides.createAgency ?? ({ execute: async () => ({}) } as any),
    overrides.updateAgency ?? ({ execute: async () => null } as any),
    overrides.deleteAgency ?? ({ execute: async () => undefined } as any),
    overrides.importMarketplacePackage ?? ({ execute: async () => ({}) } as any),
    overrides.copyAgencyToProject ?? ({ execute: async () => ({}) } as any),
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

  it('hides behavior-owned agencies from queryAgencies', async () => {
    const agencies = [
      { id: '1', name: 'User Agency', behaviorKey: null },
      { id: '2', name: 'Conversation Titles', behaviorKey: 'conversation-title' },
    ] as any[];
    const router = buildRouter({
      queryAgencies: { execute: async () => agencies },
    });

    const result = await router.queryAgencies();
    expect(result.map((a) => a.id)).toEqual(['1']);
  });

  it('hides behavior-owned agencies from queryAgenciesByIds', async () => {
    const agencies = [
      { id: '1', name: 'User Agency', behaviorKey: null },
      { id: '2', name: 'Self Improvement', behaviorKey: 'self-improvement' },
      { id: '3', name: 'Memory Extraction', behaviorKey: 'memory-extraction' },
    ] as any[];
    const router = buildRouter({
      queryAgenciesByIds: { execute: async () => agencies },
    });

    const result = await router.queryAgenciesByIds({ ids: ['1', '2', '3'] } as any);
    expect(result.map((a) => a.id)).toEqual(['1']);
  });

  it('delegates createAgency to use-case', async () => {
    const input = { name: 'New', description: 'desc', outputPath: '/out' };
    const router = buildRouter({
      createAgency: { execute: async (data: any) => ({ ...data, id: '1' }) },
    });

    const result = await router.createAgency(input as any);
    expect(result!.name).toBe('New');
  });

  it('returns a valid deletion confirmation after delegating to the use-case', async () => {
    let deletedId: string | undefined;
    const router = buildRouter({
      deleteAgency: { execute: async (id: string) => (deletedId = id) },
    });

    const result = await router.deleteAgency({ id: '00000000-0000-0000-0000-000000000001' } as any);

    expect(deletedId).toBe('00000000-0000-0000-0000-000000000001');
    expect(result).toEqual({ success: true });
  });
});
