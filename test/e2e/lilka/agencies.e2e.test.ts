import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let createAgency: CreateAgencyUseCase;
let queryAgencies: QueryAgenciesUseCase;
let queryAgencyById: QueryAgencyByIdUseCase;
let updateAgency: UpdateAgencyUseCase;
let deleteAgency: DeleteAgencyUseCase;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.agencies, e2eModules.steps, e2eModules.providers, e2eModules.models, e2eModules.agents, e2eModules.tools]));
  createAgency = app.get(CreateAgencyUseCase);
  queryAgencies = app.get(QueryAgenciesUseCase);
  queryAgencyById = app.get(QueryAgencyByIdUseCase);
  updateAgency = app.get(UpdateAgencyUseCase);
  deleteAgency = app.get(DeleteAgencyUseCase);
});

afterAll(async () => {
  await app.close();
});

describe('Agencies E2E', () => {
  it('creates, queries, updates, and deletes agency', async () => {
    const [agency, createErr] = await createAgency.execute({
      name: 'E2E Agency',
      description: 'test',
      outputPath: '/tmp',
      outputFormat: 'md',
    });
    expect(createErr).toBeNull();
    expect(agency!.id).toBeDefined();

    const [all, queryErr] = await queryAgencies.execute();
    expect(queryErr).toBeNull();
    expect(all!.length).toBeGreaterThanOrEqual(1);

    const [updated, updateErr] = await updateAgency.execute({ id: agency!.id, name: 'Updated' });
    expect(updateErr).toBeNull();
    expect(updated!.name).toBe('Updated');

    await deleteAgency.execute(agency!.id);
    const [found, findErr] = await queryAgencyById.execute(agency!.id);
    expect(findErr).toBeNull();
    expect(found).toBeNull();
  });
});
