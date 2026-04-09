import { describe, expect, it } from 'bun:test';
import { AgencyDeletionService } from '@/server/modules/lilka/agencies/domain/services/agency-deletion.service';

describe('AgencyDeletionService', () => {
  it('deletes the agency by id using the repository', async () => {
    let deletedId: string | undefined;
    const fakeRepository = {
      delete: async (id: string) => {
        deletedId = id;
      },
    };

    const service = new AgencyDeletionService(fakeRepository as any);

    await service.deleteAgency('agency-1');

    expect(deletedId).toBe('agency-1');
  });
});
