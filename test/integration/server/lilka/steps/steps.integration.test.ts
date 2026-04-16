import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { QueryStepsUseCase } from '@/server/lilka/steps/domain/use-cases/query-steps.use-case';
import { createTestApp, modules } from '../setup';

let app: any;
let queryStepsUseCase: QueryStepsUseCase;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.steps, modules.agencies, modules.providers, modules.models, modules.tools, modules.agents]));
  queryStepsUseCase = app.get(QueryStepsUseCase);
});

afterAll(async () => {
  await app.close();
});

describe('Steps integration', () => {
  it('queries steps', async () => {
    const result = await queryStepsUseCase.execute({ limit: 10, offset: 0 });
    expect(result).toHaveProperty('data');
    expect(result).toHaveProperty('total');
  });
});
