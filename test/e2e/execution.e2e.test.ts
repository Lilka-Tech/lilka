import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createE2EApp, e2eModules } from './setup';
import { ExecutionService } from '@/server/modules/execution/domain/services/execution.service';

let app: any;
let service: ExecutionService;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.execution]));
  service = app.get(ExecutionService);
});

afterAll(async () => {
  await app.close();
});

describe('Execution E2E', () => {
  it('creates and queries executions', async () => {
    const execution = await service.createExecution({ type: 'raw', input: 'test', output: 'result' });
    expect(execution.id).toBeDefined();

    const histories = await service.queryExecutionHistories(10, 0);
    expect(histories.length).toBeGreaterThanOrEqual(1);

    const found = await service.queryExecutionById(execution.id);
    expect(found).not.toBeNull();
  });
});
