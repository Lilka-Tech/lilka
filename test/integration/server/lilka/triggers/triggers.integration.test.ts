import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { QueryTriggerByIdUseCase } from '@/server/lilka/triggers/domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { createTriggersTestApp } from './triggers-test.setup';

let app: any;
let createTrigger: CreateTriggerUseCase;
let queryTriggers: QueryTriggersUseCase;
let queryTriggerById: QueryTriggerByIdUseCase;
let updateTrigger: UpdateTriggerUseCase;
let deleteTrigger: DeleteTriggerUseCase;

beforeAll(async () => {
  ({ app } = await createTriggersTestApp());
  createTrigger = app.get(CreateTriggerUseCase);
  queryTriggers = app.get(QueryTriggersUseCase);
  queryTriggerById = app.get(QueryTriggerByIdUseCase);
  updateTrigger = app.get(UpdateTriggerUseCase);
  deleteTrigger = app.get(DeleteTriggerUseCase);
});

afterAll(async () => {
  await app.close();
});

describe('TriggerService integration', () => {
  let triggerId: string;

  it('creates a trigger', async () => {
    const trigger = await createTrigger.execute({
      type: 'file-watch' as any,
      folderPath: '/tmp/test-watch',
      agencyId: '00000000-0000-0000-0000-000000000000',
      isActive: false,
      watchForAdditions: true,
      watchForModifications: false,
    });
    expect(trigger.id).toBeDefined();
    expect(trigger.folderPath).toBe('/tmp/test-watch');
    triggerId = trigger.id;
  });

  it('queries all triggers', async () => {
    const result = await queryTriggers.execute();
    expect(result.length).toBeGreaterThanOrEqual(1);
  });

  it('queries trigger by id', async () => {
    const found = await queryTriggerById.execute(triggerId);
    expect(found).not.toBeNull();
    expect(found!.folderPath).toBe('/tmp/test-watch');
  });

  it('updates a trigger', async () => {
    const updated = await updateTrigger.execute({ id: triggerId, filePattern: '.*\\.ts' });
    expect(updated).not.toBeNull();
    expect(updated!.filePattern).toBe('.*\\.ts');
  });

  it('returns null when updating non-existent trigger', async () => {
    const result = await updateTrigger.execute({
      id: '00000000-0000-0000-0000-000000000000',
      isActive: false,
    });
    expect(result).toBeNull();
  });

  it('deletes a trigger', async () => {
    const deleted = await deleteTrigger.execute(triggerId);
    expect(deleted).not.toBeNull();
    const found = await queryTriggerById.execute(triggerId);
    expect(found).toBeNull();
  });
});
