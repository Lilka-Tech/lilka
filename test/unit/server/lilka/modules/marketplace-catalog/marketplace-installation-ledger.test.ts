import { describe, expect, it } from 'bun:test';
import { MarketplaceCatalogRouter } from '@/server/lilka/marketplace-catalog/inbound/marketplace-catalog.router';

describe('Marketplace installation ledger', () => {
  it('records every supported artifact type and reconciles an exact scoped identity on version change', async () => {
    const rows: any[] = [];
    const repository = {
      findOneBy: async (where: Record<string, unknown>) => rows.find((row) => Object.entries(where).every(([key, value]) => row[key] === value)),
      create: (input: Record<string, unknown>) => ({ id: input.id ?? `installation-${rows.length + 1}`, ...input }),
      save: async (input: Record<string, unknown>) => {
        const index = rows.findIndex((row) => row.id === input.id);
        if (index >= 0) rows[index] = input;
        else rows.push(input);
        return input;
      },
    };
    const router = new MarketplaceCatalogRouter({} as never, {} as never, {} as never, repository as never);
    const artifactTypes = ['agent', 'line', 'skill', 'plugin', 'theme', 'iconTheme', 'tool', 'toolPack'] as const;

    for (const artifactType of artifactTypes) {
      await router.recordMarketplaceInstallation({
        catalog: 'public',
        artifactType,
        catalogId: `${artifactType}-listing`,
        version: '1.0.0',
        digest: `sha256:${artifactType}`,
        projectId: artifactType === 'plugin' || artifactType === 'theme' || artifactType === 'iconTheme' ? undefined : 'project-1',
        target: { id: `${artifactType}-local` },
      });
    }
    await router.recordMarketplaceInstallation({
      catalog: 'public',
      artifactType: 'line',
      catalogId: 'line-listing',
      version: '0.9.0',
      digest: 'sha256:downgraded',
      projectId: 'project-1',
      target: { agencyId: 'agency-local' },
    });

    expect(rows).toHaveLength(artifactTypes.length);
    expect(rows.find((row) => row.artifactType === 'line')).toMatchObject({
      version: '0.9.0',
      digest: 'downgraded',
      projectScope: 'project-1',
      target: { agencyId: 'agency-local' },
    });
  });
});
