import { describe, expect, it } from 'bun:test';

describe('SkillsDashboard', () => {
  it('module exports SkillsDashboard', async () => {
    const mod = await import('@/client/components/organisms/SkillsDashboard/SkillsDashboard');
    expect(mod.SkillsDashboard || mod.default).toBeDefined();
  });
});
