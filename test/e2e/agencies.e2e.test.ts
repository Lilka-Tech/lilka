import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createE2EApp, e2eModules } from './setup';
import { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';

let app: any;
let service: AgencyService;

beforeAll(async () => {
  ({ app } = await createE2EApp([
    e2eModules.agencies, e2eModules.steps, e2eModules.execution,
    e2eModules.providers, e2eModules.models, e2eModules.agents, e2eModules.tools,
  ]));
  service = app.get(AgencyService);
});

afterAll(async () => {
  await app.close();
});

describe('Agencies E2E', () => {
  it('creates, queries, updates, and deletes agency', async () => {
    const agency = await service.createAgency({ name: 'E2E Agency', description: 'test', outputPath: '/tmp', outputFormat: 'md', enableDirectChat: false });
    expect(agency.id).toBeDefined();

    const all = await service.queryAgencies();
    expect(all.length).toBeGreaterThanOrEqual(1);

    const updated = await service.updateAgency({ id: agency.id, name: 'Updated' });
    expect(updated!.name).toBe('Updated');

    await service.deleteAgency(agency.id);
    const found = await service.queryAgencyById(agency.id);
    expect(found).toBeNull();
  });
});
