import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createE2EApp, e2eModules } from './setup';
import { TaskRepository } from '@/server/modules/lilka/tasks/domain/repositories/task.repository';
import { AgencyService } from '@/server/modules/lilka/agencies/domain/services/agency.service';

let app: any;
let repo: TaskRepository;
let agencyId: string;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.tasks, e2eModules.agencies, e2eModules.providers, e2eModules.models, e2eModules.steps, e2eModules.tools]));
  repo = app.get(TaskRepository);
  const agencyService = app.get(AgencyService);
  const agency = await agencyService.createAgency({ name: 'TaskAgency', description: 'd', outputPath: '/tmp' });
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
