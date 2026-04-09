import { describe, expect, it } from 'bun:test';
import { AgencyRouter } from '@/server/modules/lilka/agencies/inbound/routers/agency.router';

describe('AgencyRouter', () => {
  it('delegates queryAgencies to service', async () => {
    const mockResult = [{ id: '1', name: 'Test' }] as any[];

    const router = new AgencyRouter({
      queryAgencies: async () => mockResult,
    } as any);

    const result = await router.queryAgencies();
    expect(result).toEqual(mockResult);
  });

  it('delegates createAgency to service', async () => {
    const input = { name: 'New', description: 'desc', outputPath: '/out' };

    const router = new AgencyRouter({
      createAgency: async (data: any) => ({ ...data, id: '1' }),
    } as any);

    const result = await router.createAgency(input as any);
    expect(result.name).toBe('New');
  });
});
