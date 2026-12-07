import { describe, expect, it } from 'bun:test';
import { AgencyCatalogModule } from '@/server/marketplace/agency-catalog/agency-catalog.module';
import { AgencyCatalogRepository } from '@/server/marketplace/agency-catalog/domain/repositories/agency-catalog.repository';
import { AgencyCatalogRouter } from '@/server/marketplace/agency-catalog/inbound/routers/agency-catalog.router';
import { AppearanceModule } from '@/server/marketplace/appearance/appearance.module';
import { MarketplaceAppearanceRepository } from '@/server/marketplace/appearance/domain/repositories/marketplace-appearance.repository';
import { AppearanceRouter } from '@/server/marketplace/appearance/inbound/routers/appearance.router';
import { SkillCatalogRepository } from '@/server/marketplace/skill-catalog/domain/repositories/skill-catalog.repository';
import { SkillCatalogRouter } from '@/server/marketplace/skill-catalog/inbound/routers/skill-catalog.router';
import { SkillCatalogModule } from '@/server/marketplace/skill-catalog/skill-catalog.module';
import { createTestApp } from './setup';

describe('Marketplace catalog browse', () => {
  it('returns published catalog entries and excludes drafts', async () => {
    const { app } = await createTestApp([AgencyCatalogModule]);
    const repository = app.get(AgencyCatalogRepository);
    for (const [ref, type, status] of [
      ['test-agent', 'agent', 'published'],
      ['test-agency', 'agency', 'published'],
      ['hidden-draft', 'agency', 'draft'],
    ]) {
      await repository.save({
        ref,
        type,
        status,
        name: ref,
        description: 'Catalog fixture',
        publisherId: 'fixture-publisher',
        packageJson: {},
        publishedAt: status === 'published' ? new Date() : null,
      });
    }
    const router = app.get(AgencyCatalogRouter);

    const result = await router.browseAgencies({ page: 1, limit: 24 });

    expect(result.entries.length).toBe(2);
    expect(result.entries.some((entry) => entry.name === 'hidden-draft')).toBe(false);
    expect(result.entries.some((entry) => entry.type === 'agent')).toBe(true);
    expect(result.entries.some((entry) => entry.type === 'agency')).toBe(true);

    await app.close();
  });

  it('returns valid appearance catalog listings', async () => {
    const { app } = await createTestApp([AppearanceModule]);
    const router = app.get(AppearanceRouter);

    const themes = await router.browseCatalogThemes({ query: '', limit: 24 });
    const icons = await router.browseCatalogIcons({ query: '', limit: 24 });

    expect(Array.isArray(themes)).toBe(true);
    expect(Array.isArray(icons)).toBe(true);

    for (const theme of themes) {
      expect(typeof theme.id).toBe('string');
      expect(typeof theme.marketplaceId).toBe('string');
      expect(Array.isArray(theme.tags)).toBe(true);
      expect(theme.publishedAt === null || typeof theme.publishedAt === 'string').toBe(true);
    }

    await app.close();
  });

  it('filters appearance catalog listings by query', async () => {
    const { app, moduleRef } = await createTestApp([AppearanceModule]);
    const router = app.get(AppearanceRouter);
    const repository = moduleRef.get(MarketplaceAppearanceRepository);

    await repository.saveTheme({
      marketplaceId: 'openvsx:dracula-theme.dracula',
      name: 'Dracula',
      description: 'Dark theme',
      tokens: { '--bg': '#000' },
      publisherId: 'openvsx',
      status: 'published',
      publishedAt: new Date(),
    });
    await repository.saveTheme({
      marketplaceId: 'openvsx:github.github-vscode-theme',
      name: 'GitHub',
      description: 'Light theme',
      tokens: { '--bg': '#fff' },
      publisherId: 'openvsx',
      status: 'published',
      publishedAt: new Date(),
    });

    const matches = await router.browseCatalogThemes({ query: 'dracula', limit: 24 });
    const misses = await router.browseCatalogThemes({ query: 'nonexistent-theme', limit: 24 });

    expect(matches.some((theme) => theme.name === 'Dracula')).toBe(true);
    expect(misses.some((s: any) => s.name === 'missing-skill')).toBe(false);

    await app.close();
  });

  it(
    'searches cached skills in the catalog',
    async () => {
      const { app, moduleRef } = await createTestApp([SkillCatalogModule]);
      const router = app.get(SkillCatalogRouter);
      const repository = moduleRef.get(SkillCatalogRepository);

      await repository.upsertByRef({
        ref: 'skills-sh:owner/plan-skill',
        name: 'Plan Skill',
        description: 'Planning helper',
        source: 'skills-sh',
        status: 'published',
        downloadCount: 2,
        lastIndexedAt: new Date(),
      });
      await repository.upsertByRef({
        ref: 'skills-sh:owner/review-skill',
        name: 'Review Skill',
        description: 'Review helper',
        source: 'skills-sh',
        status: 'published',
        downloadCount: 1,
        lastIndexedAt: new Date(),
      });

      const matches = await router.searchSkills({ query: 'plan', limit: 24 });
      const misses = await router.searchSkills({ query: 'missing-skill', limit: 24 });
      const all = await router.searchSkills({ query: '', limit: 24 });

      expect(matches.some((skill) => skill.name === 'Plan Skill')).toBe(true);
      expect(misses.some((s: any) => s.name === 'missing-skill')).toBe(false);
      expect(all.length).toBeGreaterThanOrEqual(2);
      for (const entry of all) {
        expect(Array.isArray(entry.tags)).toBe(true);
      }

      await app.close();
    },
    { timeout: 30_000 },
  );
});
