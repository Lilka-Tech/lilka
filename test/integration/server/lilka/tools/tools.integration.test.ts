import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateToolUseCase } from '@/server/lilka/tools/domain/use-cases/create-tool.use-case';
import { DeleteToolUseCase } from '@/server/lilka/tools/domain/use-cases/delete-tool.use-case';
import { QueryToolByIdUseCase } from '@/server/lilka/tools/domain/use-cases/query-tool-by-id.use-case';
import { QueryToolsUseCase } from '@/server/lilka/tools/domain/use-cases/query-tools.use-case';
import { createTestApp, modules } from '../setup';

let app: any;
let queryToolsUseCase: QueryToolsUseCase;
let queryToolByIdUseCase: QueryToolByIdUseCase;
let createToolUseCase: CreateToolUseCase;
let deleteToolUseCase: DeleteToolUseCase;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.tools]));
  queryToolsUseCase = app.get(QueryToolsUseCase);
  queryToolByIdUseCase = app.get(QueryToolByIdUseCase);
  createToolUseCase = app.get(CreateToolUseCase);
  deleteToolUseCase = app.get(DeleteToolUseCase);
});

afterAll(async () => {
  await app.close();
});

describe('Tools use-cases integration', () => {
  let toolId: string;

  it('creates a tool', async () => {
    const tool = await createToolUseCase.execute({
      name: 'test_tool',
      description: 'A test tool',
      source: 'custom',
      parametersSchema: { type: 'object', properties: { input: { type: 'string' } } },
    });
    expect(tool.id).toBeDefined();
    expect(tool.name).toBe('test_tool');
    toolId = tool.id;
  });

  it('queries all tools', async () => {
    const all = await queryToolsUseCase.execute();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('queries tools with filter', async () => {
    const filtered = await queryToolsUseCase.execute({ name: 'test_tool' });
    expect(filtered.length).toBeGreaterThanOrEqual(1);
  });

  it('queries tool by id', async () => {
    const found = await queryToolByIdUseCase.execute(toolId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('test_tool');
  });

  it('deletes a tool', async () => {
    await deleteToolUseCase.execute(toolId);
    const found = await queryToolByIdUseCase.execute(toolId);
    expect(found).toBeNull();
  });
});
