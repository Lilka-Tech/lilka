import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { DeleteSkillUseCase } from '@/server/lilka/skills/domain/use-cases/delete-skill.use-case';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let createSkill: CreateSkillUseCase;
let deleteSkill: DeleteSkillUseCase;
let querySkillById: QuerySkillByIdUseCase;
let querySkillByName: QuerySkillByNameUseCase;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.skills]));
  createSkill = app.get(CreateSkillUseCase);
  deleteSkill = app.get(DeleteSkillUseCase);
  querySkillById = app.get(QuerySkillByIdUseCase);
  querySkillByName = app.get(QuerySkillByNameUseCase);
});

afterAll(async () => {
  await app?.close();
});

describe('Skills E2E', () => {
  it('creates, queries, and deletes a skill', async () => {
    const name = `E2ESkill-${randomUUID()}`;
    const [skill, error] = await createSkill.execute({ name, description: 'e2e test skill' });
    if (error || !skill) {
      throw error ?? new Error('Expected skill to be created');
    }
    try {
      expect(skill.id).toBeDefined();

      const found = await querySkillByName.execute(name);
      expect(found).not.toBeNull();

      await deleteSkill.execute(skill.id);
      const [afterDelete] = await querySkillById.execute(skill.id);
      expect(afterDelete).toBeNull();
    } finally {
      await deleteSkill.execute(skill.id);
    }
  });
});
