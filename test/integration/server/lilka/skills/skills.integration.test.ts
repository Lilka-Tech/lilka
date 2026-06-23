import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { DeleteSkillUseCase } from '@/server/lilka/skills/domain/use-cases/delete-skill.use-case';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { UpdateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill.use-case';
import { createTestApp, modules } from '../setup';

let app: any;
let createSkill: CreateSkillUseCase;
let updateSkill: UpdateSkillUseCase;
let deleteSkill: DeleteSkillUseCase;
let querySkills: QuerySkillsUseCase;
let querySkillById: QuerySkillByIdUseCase;
let querySkillByName: QuerySkillByNameUseCase;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.skills]));
  createSkill = app.get(CreateSkillUseCase);
  updateSkill = app.get(UpdateSkillUseCase);
  deleteSkill = app.get(DeleteSkillUseCase);
  querySkills = app.get(QuerySkillsUseCase);
  querySkillById = app.get(QuerySkillByIdUseCase);
  querySkillByName = app.get(QuerySkillByNameUseCase);
});

afterAll(async () => {
  await app.close();
});

describe('Skill use-cases integration', () => {
  let skillId: string;
  const skillName = `TestSkill_${randomUUID().slice(0, 8)}`;

  it('creates a skill', async () => {
    const [skill, error] = await createSkill.execute({
      name: skillName,
      description: 'A test skill',
    });
    if (error || !skill) {
      throw error ?? new Error('Expected skill to be created');
    }
    expect(skill.id).toBeDefined();
    expect(skill.name).toBe(skillName);
    skillId = skill.id;
  });

  it('finds all skills', async () => {
    const [all, allError] = await querySkills.execute();
    if (allError) throw allError;
    expect(all!.length).toBeGreaterThanOrEqual(1);
  });

  it('finds by id', async () => {
    const [found, findError] = await querySkillById.execute(skillId);
    if (findError) throw findError;
    expect(found).not.toBeNull();
    expect(found!.name).toBe(skillName);
  });

  it('finds by name', async () => {
    const found = await querySkillByName.execute(skillName);
    expect(found).not.toBeNull();
    expect(found!.id).toBe(skillId);
  });

  it('updates a skill', async () => {
    const [updated, updateError] = await updateSkill.execute({ id: skillId, description: 'Updated desc' });
    if (updateError) throw updateError;
    expect(updated).not.toBeNull();
    expect(updated!.description).toBe('Updated desc');
  });

  it('deletes a skill', async () => {
    await deleteSkill.execute(skillId);
    const [found] = await querySkillById.execute(skillId);
    expect(found).toBeNull();
  });
});
