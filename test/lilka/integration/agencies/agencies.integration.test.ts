import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { AgencyService } from '@/server/modules/lilka/agencies/domain/services/agency.service';
import { createTestApp, modules } from '../setup';

let app: any;
let service: AgencyService;

beforeAll(async () => {
  ({ app } = await createTestApp([
    modules.agencies,
    modules.steps,
    modules.providers,
    modules.models,
    modules.agents,
    modules.tools,
  ]));
  service = app.get(AgencyService);
});

afterAll(async () => {
  await app.close();
});

describe('AgencyService integration', () => {
  let agencyId: string;

  it('creates an agency', async () => {
    const agency = await service.createAgency({
      name: 'IntegrationAgency',
      description: 'An integration test agency',
      outputPath: '/tmp/output',
      outputFormat: 'md',
      enableDirectChat: false,
    });
    expect(agency.id).toBeDefined();
    expect(agency.name).toBe('IntegrationAgency');
    agencyId = agency.id;
  });

  it('queries agencies', async () => {
    const all = await service.queryAgencies();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('queries agency by id', async () => {
    const found = await service.queryAgencyById(agencyId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('IntegrationAgency');
  });

  it('updates an agency', async () => {
    const updated = await service.updateAgency({
      id: agencyId,
      name: 'UpdatedAgency',
    });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('UpdatedAgency');
  });

  it('deletes an agency', async () => {
    await service.deleteAgency(agencyId);
    const found = await service.queryAgencyById(agencyId);
    expect(found).toBeNull();
  });
});
