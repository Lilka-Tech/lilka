import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createE2EApp, e2eModules } from './setup';
import { SkillService } from '@/server/modules/lilka/skills/domain/services/skill.service';

let app: any;
let service: SkillService;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.skills]));
  service = app.get(SkillService);
});

afterAll(async () => {
  await app.close();
});

describe('Skills E2E', () => {
  it('creates, queries, and deletes a skill', async () => {
    const skill = await service.create({ name: 'E2ESkill', description: 'test' });
    if (!skill) {
      throw new Error('Expected skill to be created');
    }
    expect(skill.id).toBeDefined();

    const found = await service.findByName('E2ESkill');
    expect(found).not.toBeNull();

    await service.delete(skill.id);
    const afterDelete = await service.findById(skill.id);
    expect(afterDelete).toBeNull();
  });
});
