import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { AgencyRouter } from '@/server/lilka/agencies/inbound/routers/agency.router';
import { createTestApp } from '../setup';

let app: any;
let agencyRouter: AgencyRouter;

beforeAll(async () => {
  ({ app } = await createTestApp([AgencyModule]));
  agencyRouter = app.get(AgencyRouter);
});

afterAll(async () => {
  await app.close();
});

describe('AgencyRouter integration', () => {
  let agencyId: string;

  it('creates an agency through router', async () => {
    const agency = await agencyRouter.createAgency({
      name: 'Test Agency',
      description: 'Test agency description',
      outputFormat: 'md',
    });
    expect(agency).not.toBeNull();
    expect(agency!.id).toBeDefined();
    agencyId = agency!.id;
  });

  it('queries agencies through router', async () => {
    const agencies = await agencyRouter.queryAgencies();
    expect(agencies).not.toBeNull();
    expect(agencies!.length).toBeGreaterThanOrEqual(1);
    expect(agencies!.some((a) => a.id === agencyId)).toBe(true);
  });

  it('queries agency by id through router', async () => {
    const found = await agencyRouter.queryAgencyById({ id: agencyId });
    expect(found).not.toBeNull();
    expect(found!.name).toBe('Test Agency');
  });

  it('updates agency through router', async () => {
    const updated = await agencyRouter.updateAgency({ id: agencyId, name: 'Updated Agency' });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('Updated Agency');
  });

  it('writes agency output through router', async () => {
    // This calls writeAgencyOutputUseCase which might depend on filesystem but we check router mapping
    await agencyRouter.writeOutput({ agencyId, output: 'Hello Agency' });
    // If it didn't throw, it's successful
  });

  it('deletes agency through router', async () => {
    await agencyRouter.deleteAgency({ id: agencyId });
    const found = await agencyRouter.queryAgencyById({ id: agencyId });
    expect(found).toBeNull();
  });
});
