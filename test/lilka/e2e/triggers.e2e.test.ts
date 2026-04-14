import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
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
  ({ app } = await createE2EApp([e2eModules.triggers]));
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
    const trigger = await createTrigger.execute({
      type: 'file-watch',
      folderPath: '/tmp/e2e',
      agencyId: '00000000-0000-0000-0000-000000000000',
      isActive: false,
      watchForAdditions: true,
      watchForModifications: false,
    });
    expect(trigger.id).toBeDefined();

    const result = await queryTriggers.execute();
    expect(result.length).toBeGreaterThanOrEqual(1);

    await deleteTrigger.execute(trigger.id);
    const found = await queryTriggerById.execute(trigger.id);
    expect(found).toBeNull();
  });
});
