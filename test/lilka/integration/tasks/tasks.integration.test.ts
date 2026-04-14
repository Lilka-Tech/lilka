import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { createTestApp, modules } from '../setup';

let app: any;
let repo: TaskRepository;
let agencyId: string;

beforeAll(async () => {
  ({ app } = await createTestApp([
    modules.tasks,
    modules.agencies,
    modules.providers,
    modules.models,
    modules.steps,
    modules.tools,
  ]));
  repo = app.get(TaskRepository);

  const createAgencyUseCase = app.get(CreateAgencyUseCase);
  const agency = await createAgencyUseCase.execute({
    name: 'TaskTestAgency',
    description: 'For task tests',
    outputPath: '/tmp',
  } as any);
  agencyId = agency.id;
});

afterAll(async () => {
  await app.close();
});

describe('TaskRepository integration', () => {
  it('creates and queries tasks', async () => {
    const [task] = await repo.createMany([
      { type: 'agency' as const, agencyId, input: 'test task input' },
    ]);
    expect(task.id).toBeDefined();
    expect(task.status).toBe('pending');

    const all = await repo.findAll();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('finds task by id', async () => {
    const [task] = await repo.createMany([
      { type: 'agency' as const, agencyId, input: 'find-by-id test' },
    ]);
    const found = await repo.findById(task.id);
    expect(found).not.toBeNull();
    expect(found!.input).toBe('find-by-id test');
  });

  it('finds tasks by status', async () => {
    const pending = await repo.findByStatus('pending');
    expect(pending.length).toBeGreaterThanOrEqual(1);
  });

  it('finds tasks by agency', async () => {
    const byAgency = await repo.findByAgencyId(agencyId);
    expect(byAgency.length).toBeGreaterThanOrEqual(1);
  });

  it('updates a task', async () => {
    const [task] = await repo.createMany([
      { type: 'agency' as const, agencyId, input: 'update test' },
    ]);
    task.status = 'running';
    await repo.save(task);

    const found = await repo.findById(task.id);
    expect(found!.status).toBe('running');
  });

  it('deletes a task', async () => {
    const [task] = await repo.createMany([
      { type: 'agency' as const, agencyId, input: 'delete test' },
    ]);
    await repo.delete(task.id);
    const found = await repo.findById(task.id);
    expect(found).toBeNull();
  });
});
