import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createTestApp, modules } from '../setup';
import { StepService } from '@/server/modules/steps/domain/services/step.service';

let app: any;
let service: StepService;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.steps, modules.execution, modules.agencies, modules.providers, modules.models, modules.tools, modules.agents]));
  service = app.get(StepService);
});

afterAll(async () => {
  await app.close();
});

describe('StepService integration', () => {
  it('queries steps', async () => {
    const result = await service.querySteps({ limit: 10, offset: 0 });
    expect(result).toHaveProperty('data');
    expect(result).toHaveProperty('total');
  });
});
