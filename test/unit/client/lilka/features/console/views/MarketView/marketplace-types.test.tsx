import { expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarketCard } from '@/client/lilka/features/console/views/MarketView/MarketCard';
import { MarketplaceDetailPanel } from '@/client/lilka/features/console/views/MarketView/MarketplaceDetailPanel';
import { MarketplacePreviewDialog } from '@/client/lilka/features/console/views/MarketView/MarketplacePreviewDialog';
import { countMarketplaceTypes, MARKETPLACE_TYPES } from '@/client/lilka/features/console/views/MarketView/marketplaceTypes';
import type { ListingType, MarketItem } from '@/client/lilka/features/console/views/MarketView/types';

it('counts every catalog type and counts active plus installed only once', () => {
  const items = (Object.keys(MARKETPLACE_TYPES) as ListingType[]).map((type) => ({ type, installed: true, active: true }));
  expect(countMarketplaceTypes([...items, { type: 'tool' }])).toEqual({
    agent: 1,
    line: 1,
    skill: 1,
    plugin: 1,
    theme: 1,
    iconTheme: 1,
    tool: 2,
    toolPack: 1,
    hook: 1,
    triggerPack: 1,
    installed: 10,
    discover: 11,
  });
});
for (const [type, label] of [
  ['tool', 'tool'],
  ['toolPack', 'tool pack'],
  ['plugin', 'plugin'],
] as const) {
  it(`identifies ${type} consistently in card, detail, and preview actions`, () => {
    const item: MarketItem = {
      id: type,
      type,
      title: 'Fixture',
      description: 'Public description',
      tags: [],
      sellerId: null,
      sellerName: null,
      sellerAvatarUrl: null,
      price: 0,
      currency: 'usd',
      status: 'published',
      downloadCount: 0,
      createdAt: '',
      publishedAt: null,
    };
    for (const element of [
      <MarketCard key="MarketCard" item={item} />,
      <MarketplaceDetailPanel key="MarketplaceDetailPanel" item={item} isInstalling={false} installError={null} onPreview={() => {}} />,
      <MarketplacePreviewDialog key="MarketplacePreviewDialog" item={item} onInstall={() => {}} onClose={() => {}} />,
    ]) {
      const html = renderToStaticMarkup(element);
      expect(html).toContain(label);
      expect(html).not.toContain('>ícones<');
    }
    expect(renderToStaticMarkup(<MarketplacePreviewDialog item={item} onInstall={() => {}} onClose={() => {}} />)).toContain(`Install ${label}`);
  });
}

it('previews installed colors in a scoped element without requiring activation', async () => {
  const { ThemePalettePreview } = await import('@/client/lilka/features/console/views/MarketView/ThemePalettePreview');
  const tokens = { '--lk-bg': '#123456', '--lk-fg': '#eeeeee', '--lk-accent': '#abcdef', '--lk-panel': '#222222', '--lk-border': '#444444' };
  const before = { ...tokens };
  const html = renderToStaticMarkup(<ThemePalettePreview tokens={tokens} />);
  expect(html).toContain('Isolated color preview');
  expect(html).toContain('--lk-bg:#123456');
  expect(html).toContain('does not change the active theme');
  expect(html).not.toContain('<style');
  expect(tokens).toEqual(before);
  expect(renderToStaticMarkup(<ThemePalettePreview />)).toContain('colors are not available locally');
});

it('labels the hook category as Hooks (without DotAgents) and renders official hook pack previews', async () => {
  const { toOfficialHookPackItems } = await import('@/client/lilka/features/console/views/MarketView/marketView.mappers');
  expect(MARKETPLACE_TYPES.hook.category).toBe('Hooks');
  expect(MARKETPLACE_TYPES.hook.label).toBe('Hook Pack');

  const [claudeItem] = toOfficialHookPackItems([
    {
      slug: 'claude-code',
      name: 'Claude Code',
      description: 'Claude Code harness hooks',
      version: '1.0.0',
      publisher: 'Lilka Official',
      tags: ['claude-code'],
      publishedAt: '2026-12-15T00:00:00.000Z',
      hooks: [{ slug: 'claude_context_limit_handoff', name: 'Checkpoint de limite', event: 'context_limit_reached', description: 'Checkpoint', enabled: true }],
      installedInUser: false,
      installedInProject: false,
    },
  ]);

  expect(claudeItem?.officialHookPackSlug).toBe('claude-code');
  const detailHtml = renderToStaticMarkup(<MarketplaceDetailPanel item={claudeItem!} isInstalling={false} installError={null} onPreview={() => {}} />);
  expect(detailHtml).toContain('~/.agents/hooks/claude-code/');
  expect(detailHtml).toContain('context_limit_reached');
  expect(detailHtml).toContain('Checkpoint de limite');
});
