import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createTestApp, modules } from '../setup';
import { ExecutionService } from '@/server/modules/execution/domain/services/execution.service';

let app: any;
let service: ExecutionService;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.execution]));
  service = app.get(ExecutionService);
});

afterAll(async () => {
  await app.close();
});

describe('ExecutionService integration', () => {
  let executionId: string;

  it('creates a raw execution', async () => {
    const execution = await service.createExecution({
      type: 'raw',
      input: 'test input',
      output: 'test output',
    });
    expect(execution.id).toBeDefined();
    expect(execution.type).toBe('raw');
    executionId = execution.id;
  });

  it('queries execution histories', async () => {
    const histories = await service.queryExecutionHistories(10, 0);
    expect(histories.length).toBeGreaterThanOrEqual(1);
  });

  it('queries execution by id', async () => {
    const found = await service.queryExecutionById(executionId);
    expect(found).not.toBeNull();
    expect(found!.input).toBe('test input');
  });

  it('queries by type', async () => {
    const raw = await service.queryExecutionHistoriesByType('raw', 10, 0);
    expect(raw.length).toBeGreaterThanOrEqual(1);
  });

  it('returns null for non-existent id', async () => {
    const found = await service.queryExecutionById('00000000-0000-0000-0000-000000000000');
    expect(found).toBeNull();
  });
});
