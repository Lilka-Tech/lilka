import { describe, expect, it, mock } from 'bun:test';
import { InstalledSkillCatalogSourceAdapter } from '@/server/lilka/skills/outbound/adapters/catalog/installed-skill-catalog-source.adapter';

describe('InstalledSkillCatalogSourceAdapter', () => {
  it('installs local skill refs by normalized skill name when the ref id is not a UUID', async () => {
    const adapter = new InstalledSkillCatalogSourceAdapter(
      {
        execute: mock(async () => [
          [
            {
              id: 'skill-1',
              name: 'Browser',
              description: 'Browser automation',
              files: [],
            },
          ],
          null,
        ]),
      } as any,
      {
        execute: mock(async () => [null, null]),
      } as any,
    );

    await expect(adapter.install('installed:Browser')).resolves.toEqual({ skillId: 'skill-1' });
  });
});
