import { describe, expect, it, mock } from 'bun:test';
import { CallbackWorkerService } from '@/server/apps/coding-agents/cloud/domain/services/callback-worker.service';
import { CloudMaintenanceWorkerService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-maintenance-worker.service';

describe('CallbackWorkerService', () => {
  it('does not start PostgreSQL-specific background work on the local SQLite database', () => {
    const dataSource = { options: { type: 'sqlite' }, query: mock(() => Promise.resolve([])) } as any;
    const worker = new CallbackWorkerService(dataSource, {} as any, {} as any, {} as any);

    worker.onApplicationBootstrap();

    expect((worker as any).timer).toBeUndefined();
    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('schedules background work for PostgreSQL', () => {
    const dataSource = { options: { type: 'postgres' } } as any;
    const worker = new CallbackWorkerService(dataSource, {} as any, {} as any, {} as any);

    worker.onApplicationBootstrap();

    expect((worker as any).timer).toBeDefined();
    worker.onApplicationShutdown();
  });
});

describe('CloudMaintenanceWorkerService', () => {
  it('does not run PostgreSQL maintenance queries on the local SQLite database', () => {
    const operations = { runMaintenance: mock(() => Promise.resolve({})) };
    const lifecycle = { processDueDeletion: mock(() => Promise.resolve()) };
    const worker = new CloudMaintenanceWorkerService({ options: { type: 'sqlite' } } as any, operations as any, lifecycle as any);

    worker.onApplicationBootstrap();

    expect((worker as any).timer).toBeUndefined();
    expect(operations.runMaintenance).not.toHaveBeenCalled();
  });
});
