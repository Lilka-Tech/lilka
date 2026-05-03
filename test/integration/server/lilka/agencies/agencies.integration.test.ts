import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { createTestApp, modules } from '../setup';

let app: any;
let createAgency: CreateAgencyUseCase;
let queryAgencies: QueryAgenciesUseCase;
let queryAgencyById: QueryAgencyByIdUseCase;
let updateAgency: UpdateAgencyUseCase;
let deleteAgency: DeleteAgencyUseCase;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.agencies, modules.steps, modules.providers, modules.models, modules.agents, modules.tools]));
  createAgency = app.get(CreateAgencyUseCase);
  queryAgencies = app.get(QueryAgenciesUseCase);
  queryAgencyById = app.get(QueryAgencyByIdUseCase);
  updateAgency = app.get(UpdateAgencyUseCase);
  deleteAgency = app.get(DeleteAgencyUseCase);
});

afterAll(async () => {
  await app.close();
});

describe('AgencyService integration', () => {
  let agencyId: string;

  it('creates an agency', async () => {
    const [agency, createErr] = await createAgency.execute({
      name: 'IntegrationAgency',
      description: 'An integration test agency',
      outputPath: '/tmp/output',
      outputFormat: 'md',
    });
    expect(createErr).toBeNull();
    expect(agency!.id).toBeDefined();
    expect(agency!.name).toBe('IntegrationAgency');
    agencyId = agency!.id;
  });

  it('queries agencies', async () => {
    const [all, queryErr] = await queryAgencies.execute();
    expect(queryErr).toBeNull();
    expect(all!.length).toBeGreaterThanOrEqual(1);
  });

  it('queries agency by id', async () => {
    const [found, findErr] = await queryAgencyById.execute(agencyId);
    expect(findErr).toBeNull();
    expect(found).not.toBeNull();
    expect(found!.name).toBe('IntegrationAgency');
  });

  it('updates an agency', async () => {
    const [updated, updateErr] = await updateAgency.execute({
      id: agencyId,
      name: 'UpdatedAgency',
    });
    expect(updateErr).toBeNull();
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('UpdatedAgency');
  });

  it('deletes an agency', async () => {
    await deleteAgency.execute(agencyId);
    const [found, findErr] = await queryAgencyById.execute(agencyId);
    expect(findErr).toBeNull();
    expect(found).toBeNull();
  });
});
