import { describe, expect, it } from 'bun:test';
import { LineRouter } from '@/server/lilka/agencies/inbound/routers/line.router';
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
  publishAgencyCloudArtifact?: any;
};

const buildRouter = (overrides: UseCaseOverrides = {}) =>
  new LineRouter(
    createPinoLoggerMock() as any,
    overrides.queryAgencies ?? ({ execute: async () => [] } as any),
    overrides.queryAgencyById ?? ({ execute: async () => null } as any),
    overrides.queryAgenciesByIds ?? ({ execute: async () => [] } as any),
    overrides.createAgency ?? ({ execute: async () => ({}) } as any),
    overrides.updateAgency ?? ({ execute: async () => null } as any),
    overrides.deleteAgency ?? ({ execute: async () => undefined } as any),
    overrides.importMarketplacePackage ?? ({ execute: async () => ({}) } as any),
    overrides.copyAgencyToProject ?? ({ execute: async () => ({}) } as any),
    overrides.publishAgencyCloudArtifact ?? ({ execute: async () => ({}) } as any),
  );

describe('LineRouter', () => {
  it('delegates queryLines to use-case', async () => {
    const mockResult = [{ id: '1', name: 'Test' }] as any[];
    const router = buildRouter({
      queryAgencies: { execute: async () => mockResult },
    });

    const result = await router.queryLines();
    expect(result).toEqual(mockResult);
  });

  it('shows seeded lines in queryLines', async () => {
    const lines = [
      { id: '1', name: 'User Line', behaviorKey: null },
      { id: '2', name: 'Conversation Titles', behaviorKey: 'conversation-title' },
    ] as any[];
    const router = buildRouter({
      queryAgencies: { execute: async () => lines },
    });

    const result = await router.queryLines();
    expect(result.map((a) => a.id)).toEqual(['1', '2']);
  });

  it('shows seeded lines in queryLinesByIds', async () => {
    const lines = [
      { id: '1', name: 'User Line', behaviorKey: null },
      { id: '2', name: 'Self Improvement', behaviorKey: 'self-improvement' },
      { id: '3', name: 'Memory Extraction', behaviorKey: 'memory-extraction' },
    ] as any[];
    const router = buildRouter({
      queryAgenciesByIds: { execute: async () => lines },
    });

    const result = await router.queryLinesByIds({ ids: ['1', '2', '3'] } as any);
    expect(result.map((a) => a.id)).toEqual(['1', '2', '3']);
  });

  it('delegates createLine to use-case', async () => {
    const input = { name: 'New', description: 'desc', outputPath: '/out' };
    const router = buildRouter({
      createAgency: { execute: async (data: any) => ({ ...data, id: '1' }) },
    });

    const result = await router.createLine(input as any);
    expect(result!.name).toBe('New');
  });

  it('returns a valid deletion confirmation after delegating to the use-case', async () => {
    let deletedId: string | undefined;
    const router = buildRouter({
      deleteAgency: { execute: async (id: string) => (deletedId = id) },
    });

    const result = await router.deleteLine({ id: '00000000-0000-0000-0000-000000000001' } as any);

    expect(deletedId).toBe('00000000-0000-0000-0000-000000000001');
    expect(result).toEqual({ success: true });
  });
});
