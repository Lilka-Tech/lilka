import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let repo: TaskRepository;
let agencyId: string;

beforeAll(async () => {
  ({ app } = await createE2EApp([
    e2eModules.tasks,
    e2eModules.agencies,
    e2eModules.providers,
    e2eModules.models,
    e2eModules.steps,
    e2eModules.tools,
    e2eModules.triggers,
  ]));
  repo = app.get(TaskRepository);
  const createAgencyUseCase = app.get(CreateAgencyUseCase);
  const agency = await createAgencyUseCase.execute({
    name: 'TaskAgency',
    description: 'd',
    outputPath: '/tmp',
  } as any);
  agencyId = agency.id;
});

afterAll(async () => {
  await app.close();
});

describe('Tasks E2E', () => {
  it('creates, queries, and deletes tasks', async () => {
    const [task] = await repo.createMany([{ type: 'agency' as const, agencyId, input: 'e2e test task' }]);
    expect(task.id).toBeDefined();

    const all = await repo.findAll();
    expect(all.length).toBeGreaterThanOrEqual(1);

    const found = await repo.findById(task.id);
    expect(found).not.toBeNull();

    await repo.delete(task.id);
    const afterDelete = await repo.findById(task.id);
    expect(afterDelete).toBeNull();
  });
});
