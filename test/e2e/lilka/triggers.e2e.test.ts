import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { EnsureDefaultProjectUseCase } from '@/server/lilka/projects/domain/use-cases/ensure-default-project.use-case';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { QueryTriggerByIdUseCase } from '@/server/lilka/triggers/domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let createTrigger: CreateTriggerUseCase;
let queryTriggers: QueryTriggersUseCase;
let queryTriggerById: QueryTriggerByIdUseCase;
let deleteTrigger: DeleteTriggerUseCase;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.projects, e2eModules.agencies, e2eModules.triggers]));
  createTrigger = app.get(CreateTriggerUseCase);
  queryTriggers = app.get(QueryTriggersUseCase);
  queryTriggerById = app.get(QueryTriggerByIdUseCase);
  deleteTrigger = app.get(DeleteTriggerUseCase);
});

afterAll(async () => {
  await app.close();
});

describe('Triggers E2E', () => {
  it('creates, queries, and deletes triggers', async () => {
    const project = await app.get(EnsureDefaultProjectUseCase).execute();
    const agency = await app.get(CreateAgencyUseCase).execute({ name: 'Trigger E2E agency', description: 'Target', projectId: project.id });
    const trigger = await createTrigger.execute({
      projectId: project.id,
      type: 'file-watch',
      folderPath: '/tmp/e2e',
      agencyId: agency.id,
      isActive: false,
      watchForAdditions: true,
      watchForModifications: false,
    });
    expect(trigger.id).toBeDefined();

    const result = await queryTriggers.execute(project.id);
    expect(result.length).toBeGreaterThanOrEqual(1);

    await deleteTrigger.execute(project.id, trigger.id);
    const found = await queryTriggerById.execute(project.id, trigger.id);
    expect(found).toBeNull();
  });
});
