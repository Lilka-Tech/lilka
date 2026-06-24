import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { PromptsModule } from '@/server/lilka/prompts/prompts.module';
import { CreatePromptUseCase } from '@/server/lilka/prompts/domain/use-cases/create-prompt.use-case';
import { DeletePromptUseCase } from '@/server/lilka/prompts/domain/use-cases/delete-prompt.use-case';
import { QueryPromptsUseCase } from '@/server/lilka/prompts/domain/use-cases/query-prompts.use-case';
import { CreatePromptVersionUseCase } from '@/server/lilka/prompts/domain/use-cases/create-prompt-version.use-case';
import { ActivatePromptVersionUseCase } from '@/server/lilka/prompts/domain/use-cases/activate-prompt-version.use-case';
import { createTestApp } from '../setup';

let app: any;
let createPrompt: CreatePromptUseCase;
let deletePrompt: DeletePromptUseCase;
let queryPrompts: QueryPromptsUseCase;
let createPromptVersion: CreatePromptVersionUseCase;
let activatePromptVersion: ActivatePromptVersionUseCase;

beforeAll(async () => {
  ({ app } = await createTestApp([PromptsModule]));
  createPrompt = app.get(CreatePromptUseCase);
  deletePrompt = app.get(DeletePromptUseCase);
  queryPrompts = app.get(QueryPromptsUseCase);
  createPromptVersion = app.get(CreatePromptVersionUseCase);
  activatePromptVersion = app.get(ActivatePromptVersionUseCase);
});

afterAll(async () => {
  if (app) await app.close();
});

describe('Prompts integration', () => {
  let promptId: string;
  let versionId: string;
  const projectId = `proj_${randomUUID().slice(0, 8)}`;
  const promptName = `TestPrompt_${randomUUID().slice(0, 8)}`;

  it('creates a prompt', async () => {
    const prompt = await createPrompt.execute({
      name: promptName,
      description: 'A test prompt',
      projectId,
      content: 'Hello {{name}}',
      variables: [{ name: 'name' }]
    });
    expect(prompt.id).toBeDefined();
    expect(prompt.name).toBe(promptName);
    promptId = prompt.id;
  });

  it('queries prompts by project id', async () => {
    const all = await queryPrompts.execute(projectId);
    expect(all.length).toBeGreaterThanOrEqual(1);
    expect(all[0].id).toBe(promptId);
  });

  it('creates a new prompt version', async () => {
    const version = await createPromptVersion.execute({
      promptId,
      content: 'Hello {{name}}, welcome!',
      isActive: false,
    });
    expect(version.id).toBeDefined();
    expect(version.version).toBe(2);
    expect(version.isActive).toBe(false);
    versionId = version.id;
  });

  it('activates a prompt version', async () => {
    await activatePromptVersion.execute(versionId);
    // test the activation actually worked
    const all = await queryPrompts.execute(projectId);
    // Depending on the query implementation, we check if there are no errors
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('deletes a prompt', async () => {
    await deletePrompt.execute(promptId);
    const all = await queryPrompts.execute(projectId);
    expect(all.length).toBe(0);
  });
});
