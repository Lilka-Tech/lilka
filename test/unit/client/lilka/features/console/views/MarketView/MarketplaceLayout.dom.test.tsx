import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ContextNav } from '@/client/lilka/components/shells/ContextNav';
import { FeatureCard } from '@/client/lilka/features/console/views/MarketView/FeatureCard';
import { MarketCard } from '@/client/lilka/features/console/views/MarketView/MarketCard';
import { MarketplaceCompactNavigation } from '@/client/lilka/features/console/views/MarketView/MarketplaceCompactNavigation';
import { MarketplaceContentArea, MarketplaceExplorer, MarketplaceTopBar } from '@/client/lilka/features/console/views/MarketView/MarketplaceLayout';
import { buildMarketplaceNavGroups, countMarketplaceCategories } from '@/client/lilka/features/console/views/MarketView/marketplaceTypes';
import type { MarketItem } from '@/client/lilka/features/console/views/MarketView/types';

let root: Root;
let container: HTMLDivElement;

const item = (overrides: Partial<MarketItem> = {}): MarketItem => ({
  id: 'agency-1',
  sellerId: 'lilka',
  sellerName: 'Lilka Official',
  sellerAvatarUrl: null,
  type: 'line',
  title: 'Delivery Agency',
  description: 'A complete delivery graph',
  tags: ['delivery'],
  price: 0,
  currency: 'usd',
  status: 'published',
  downloadCount: 12,
  createdAt: new Date(0).toISOString(),
  publishedAt: null,
  origin: 'official',
  ...overrides,
});

describe('Marketplace browse and lifecycle DOM', () => {
  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      HTMLInputElement: browser.HTMLInputElement,
      Node: browser.Node,
      Event: browser.Event,
      MouseEvent: browser.MouseEvent,
      navigator: browser.navigator,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('separates Capabilities and Appearance in sidebar navigation and omits zero counts', async () => {
    const counts = countMarketplaceCategories([
      item({ id: 'a1', type: 'agent' }),
      item({ id: 'l1', type: 'line', installed: true }),
      item({ id: 't1', type: 'theme', installed: true }),
    ]);
    const groups = buildMarketplaceNavGroups(counts);

    let selected = '';
    await act(async () =>
      root.render(<ContextNav groups={groups} activeId="discover" onSelect={(id) => (selected = id)} ariaLabel="Marketplace categories" variant="explorer" />),
    );

    expect(groups.map((g) => g.id)).toEqual(['primary', 'capabilities', 'appearance']);
    expect(groups[0]?.items.map((i) => i.id)).toEqual(['discover', 'installed']);
    expect(groups[1]?.items.map((i) => i.id)).toEqual(['agent', 'line', 'skill', 'tool', 'toolPack', 'hook', 'triggerPack', 'mcp', 'plugin']);
    expect(groups[2]?.items.map((i) => i.id)).toEqual(['iconTheme']);

    expect(container.textContent).toContain('Capabilities');
    expect(container.textContent).toContain('Appearance');
    expect(container.textContent).toContain('Lines');
    expect(container.textContent).toContain('MCP');
    // Zero counts are never rendered
    const renderedCounts = [...container.querySelectorAll('[data-count]')].map((el) => el.textContent);
    expect(renderedCounts).not.toContain('0');

    const mcpButton = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes('MCP'));
    await act(async () => mcpButton?.click());
    expect(selected).toBe('mcp');
  });

  it('keeps category navigation and installation feedback available in the compact catalog without zero counts', async () => {
    let category = '',
      back = 0;
    const categories = [
      { id: 'discover', label: 'Descobrir', count: 8 },
      { id: 'mcp', label: 'MCP', count: 0 },
      { id: 'plugin', label: 'Plugins', count: 1 },
    ];
    const props = {
      categories,
      category: 'discover',
      selected: false,
      onCategoryChange: (value: string) => {
        category = value;
      },
      onBack: () => {
        back++;
      },
      notice: 'Checkout cancelado',
      error: 'Falha no download',
      busy: true,
    };
    await act(async () => root.render(<MarketplaceCompactNavigation {...props} />));
    const picker = container.querySelector('select')!;
    expect(picker.getAttribute('aria-label')).toBe('Marketplace category');
    expect([...picker.options].map((option) => option.text)).toEqual(['Descobrir (8)', 'MCP', 'Plugins (1)']);
    await act(async () => {
      picker.value = 'plugin';
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(category).toBe('plugin');
    expect(container.textContent).toContain('Checkout cancelado');
    expect(container.textContent).toContain('Installing package');
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Falha no download');
    expect(container.textContent).not.toContain('Back to catalog');
    await act(async () => root.render(<MarketplaceCompactNavigation {...props} category="plugin" selected />));
    expect(container.querySelector('select')?.value).toBe('plugin');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
    const button = [...container.querySelectorAll('button')].find((element) => element.textContent?.includes('Back to catalog'))!;
    await act(async () => button.click());
    expect(back).toBe(1);
  });

  it('renders unified top bar with search, quick filters, sort, scope selector, and discreet Publish action', async () => {
    let quickFilter = 'all';
    let sort = 'recent';
    let scopeProject: string | null = null;
    let publishClicks = 0;

    await act(async () =>
      root.render(
        <MarketplaceTopBar
          search=""
          onSearchChange={() => undefined}
          quickFilter="all"
          onQuickFilterChange={(val) => (quickFilter = val)}
          sort="recent"
          onSortChange={(val) => (sort = val)}
          activeProjectId={null}
          onScopeChange={(val) => (scopeProject = val)}
          projects={[{ id: 'proj-1', name: 'Lilka' }]}
          onPublish={() => publishClicks++}
        />,
      ),
    );

    const searchInput = container.querySelector('input[type="search"]') as HTMLInputElement;
    expect(searchInput.placeholder).toContain('Search by name or tag');

    const officialFilter = [...container.querySelectorAll('button')].find((btn) => btn.textContent === 'Official');
    await act(async () => officialFilter?.click());
    expect(quickFilter).toBe('official');

    const scopeSelect = container.querySelector('select[aria-label="Install scope"]') as HTMLSelectElement;
    await act(async () => {
      scopeSelect.value = 'proj-1';
      scopeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(scopeProject).toBe('proj-1');

    const sortSelect = container.querySelector('select[aria-label="Sort Marketplace"]') as HTMLSelectElement;
    expect([...sortSelect.options].map((opt) => opt.text)).toEqual(['Newest', 'Name']);
    await act(async () => {
      sortSelect.value = 'name';
      sortSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(sort).toBe('name');

    const publishBtn = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes('Publish'));
    await act(async () => publishBtn?.click());
    expect(publishClicks).toBe(1);
  });

  it('announces checkout cancellation without rendering a blocking Publish package empty state', async () => {
    await act(async () =>
      root.render(
        <MarketplaceContentArea
          selectedItem={null}
          category="discover"
          isInstalling={false}
          installError={null}
          installationNotice="Checkout cancelado. Se quiser continuar, selecione o recurso novamente."
          onInstall={() => undefined}
          onRemove={() => undefined}
          onPreview={() => undefined}
        />,
      ),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Checkout cancelado');
    expect(container.textContent).not.toContain('Publish package');
    expect(container.textContent).not.toContain('No package selected');
  });

  it('renders compact catalog rows with only essential fields and no repeated catalog label', async () => {
    let selected = '';
    await act(async () =>
      root.render(
        <MarketplaceExplorer
          items={[
            item({ id: 'skill-1', type: 'skill', title: 'TDD Skill', origin: 'official', installed: true, sourceLabel: 'Lilka Marketplace' }),
            item({
              id: 'plugin-1',
              type: 'plugin',
              title: 'Community Lint',
              sellerId: 'acme',
              sellerName: 'Acme',
              origin: 'community',
              sourceLabel: 'Lilka Marketplace',
            }),
          ]}
          selectedId="skill-1"
          isLoading={false}
          hasError={false}
          search=""
          onSelect={(id) => (selected = id)}
          onReload={() => undefined}
          sourceWarnings={[]}
        />,
      ),
    );
    expect(container.textContent).toContain('TDD Skill');
    expect(container.textContent).toContain('Official');
    expect(container.textContent).toContain('Installed');
    expect(container.textContent).toContain('Community Lint');
    expect(container.textContent).toContain('Community');
    expect(container.textContent).not.toContain('Lilka Marketplace');

    const resultButton = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Community Lint'));
    await act(async () => resultButton?.click());
    expect(selected).toBe('plugin-1');

    await act(async () =>
      root.render(
        <MarketplaceExplorer
          items={[]}
          selectedId={null}
          isLoading={false}
          hasError={false}
          search="missing"
          onSelect={() => undefined}
          onClearFilters={() => undefined}
          onReload={() => undefined}
          sourceWarnings={[]}
        />,
      ),
    );
    expect(container.textContent).toContain('No matching packages');
    expect(container.textContent).not.toContain('Publish package');
  });

  it('keeps public results selectable while the paid catalog is loading', async () => {
    let selected = '';
    const render = (isPaidLoading: boolean) =>
      act(async () =>
        root.render(
          <MarketplaceExplorer
            items={[item()]}
            selectedId={null}
            isLoading={false}
            isPaidLoading={isPaidLoading}
            hasError={false}
            search=""
            onSelect={(id) => {
              selected = id;
            }}
            onReload={() => undefined}
            sourceWarnings={[]}
          />,
        ),
      );
    await render(true);
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Refreshing paid catalog…');
    const result = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Delivery Agency'));
    await act(async () => result!.click());
    expect(selected).toBe('agency-1');
    await render(false);
    expect(container.textContent).not.toContain('Refreshing paid catalog…');
    expect(container.textContent).toContain('Delivery Agency');
  });

  it('keeps paid results selectable while the Git catalog is loading', async () => {
    let selected = '';
    await act(async () =>
      root.render(
        <MarketplaceExplorer
          items={[item({ id: 'paid-tool', type: 'tool', title: 'Available paid tool', price: 150, origin: 'community' })]}
          selectedId={null}
          isLoading={true}
          isPaidLoading={false}
          hasError={false}
          search=""
          onSelect={(id) => {
            selected = id;
          }}
          onReload={() => undefined}
          sourceWarnings={[]}
        />,
      ),
    );
    expect(container.textContent).toContain('Available paid tool');
    expect(container.textContent).toContain('Loading catalog');
    const result = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Available paid tool'));
    await act(async () => result!.click());
    expect(selected).toBe('paid-tool');
  });

  it('retries a partial catalog failure while keeping public results available', async () => {
    let reloads = 0;
    await act(async () =>
      root.render(
        <MarketplaceExplorer
          items={[item()]}
          selectedId={null}
          isLoading={false}
          hasError={false}
          search=""
          onSelect={() => undefined}
          onReload={() => {
            reloads++;
          }}
          sourceWarnings={['O catálogo pago está indisponível; itens públicos continuam disponíveis.']}
        />,
      ),
    );
    expect(container.textContent).toContain('Delivery Agency');
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Retry catalog refresh'));
    expect(retry).toBeDefined();
    await act(async () => retry!.click());
    expect(reloads).toBe(1);
  });

  it('does not invent a public graph on agency cards', async () => {
    await act(async () =>
      root.render(
        <>
          <MarketCard item={item()} />
          <FeatureCard item={item()} />
        </>,
      ),
    );
    expect(container.textContent).toContain('steps declared by the author');
    expect(container.textContent).not.toContain('Research');
    expect(container.textContent).not.toContain('Draft');
    expect(container.querySelector('svg[role="img"]')).toBeNull();
  });

  it('shows install, update, uninstall, view diff, disk manifest, scope precedence, and env isolation in Inspector', async () => {
    const actions: string[] = [];
    const render = async (selectedItem: MarketItem, activeScope: 'user' | 'project' = 'user') =>
      act(async () =>
        root.render(
          <MarketplaceContentArea
            selectedItem={selectedItem}
            category={selectedItem.type}
            activeScope={activeScope}
            isInstalling={false}
            installError="Falha de rede"
            onInstall={() => actions.push('install')}
            onRemove={() => actions.push('remove')}
            onPreview={() => actions.push('preview')}
          />,
        ),
      );

    await render(item());
    expect(container.textContent).toContain('Public workflow details are not available in this catalog.');
    expect(container.textContent).toContain('Precedence: Subproject > Project > User');
    expect(container.textContent).not.toContain('Research');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Falha de rede');
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Install'))?.click());

    await render(
      item({
        installed: true,
        versionChangeAvailable: true,
        marketplaceCatalogVersion: '2.0.0',
        removalTarget: { kind: 'tool', projectId: 'project-1', ref: 'agency-1' },
      }),
    );
    const update = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Change version'));
    expect(update).toBeTruthy();
    await act(async () => update?.click());

    const viewDiffBtn = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('View diff'));
    expect(viewDiffBtn).toBeTruthy();
    await act(async () => viewDiffBtn?.click());
    expect(container.textContent).toContain('Package diff');

    await render(item({ installed: true, removalTarget: { kind: 'tool', projectId: 'project-1', ref: 'agency-1' } }));
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Uninstall'))?.click());
    expect(actions).toEqual(['install', 'install', 'remove']);

    // Verify Skill manifest preserves SKILL.md alongside lilka.tool.yaml + env isolation for tool packages
    await render(item({ id: 'skill-tdd', type: 'skill', title: 'tdd', marketplaceCatalogId: 'tdd', tags: ['scripts'] }), 'project');
    expect(container.textContent).toContain('.agents/skills/tdd/SKILL.md');
    expect(container.textContent).toContain('.agents/skills/tdd/lilka.tool.yaml');
    expect(container.textContent).toContain('never modifies SKILL.md');
    expect(container.textContent).toContain('.env.example');
    expect(container.textContent).toContain('Environment & secrets isolation');
  });
});
