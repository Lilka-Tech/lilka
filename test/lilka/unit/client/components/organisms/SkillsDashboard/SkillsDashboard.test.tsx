import { describe, expect, it } from 'bun:test';

describe('SkillsDashboard', () => {
  it('module exports SkillsDashboard', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/SkillsDashboard/SkillsDashboard.js'
    );
    expect(mod.SkillsDashboard || mod.default).toBeDefined();
  });
});
