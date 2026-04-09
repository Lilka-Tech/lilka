import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { StepService } from '@/server/modules/lilka/steps/domain/services/step.service';
import { createTestApp, modules } from '../setup';

let app: any;
let service: StepService;

beforeAll(async () => {
  ({ app } = await createTestApp([
    modules.steps,
    modules.agencies,
    modules.providers,
    modules.models,
    modules.tools,
    modules.agents,
  ]));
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
