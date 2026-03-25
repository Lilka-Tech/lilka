import { describe, expect, it } from 'bun:test';
import {
  CreateSkillSchema,
  InstallSkillMutationInput,
} from '@/server/modules/skills/inbound/dtos/skill.dtos';

describe('Skill DTOs', () => {
  it('validates CreateSkillSchema', () => {
    const result = CreateSkillSchema.safeParse({
      name: 'Test Skill',
      description: 'A skill',
      promptTemplate: 'You are a helper',
    });
    expect(result.success).toBe(true);
  });

  it('validates InstallSkillMutationInput', () => {
    const result = InstallSkillMutationInput.safeParse({
      repo: 'https://github.com/user/skill',
    });
    expect(result.success).toBe(true);
  });
});
