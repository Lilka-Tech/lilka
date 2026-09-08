import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FeatureCard } from '@/client/lilka/features/console/views/MarketView/FeatureCard';
import { MarketCard } from '@/client/lilka/features/console/views/MarketView/MarketCard';
import { MarketplaceCompactNavigation } from '@/client/lilka/features/console/views/MarketView/MarketplaceCompactNavigation';
import { MarketplaceContentArea, MarketplaceExplorer } from '@/client/lilka/features/console/views/MarketView/MarketplaceLayout';
import type { MarketItem } from '@/client/lilka/features/console/views/MarketView/types';

let root: Root;
let container: HTMLDivElement;

const item = (overrides: Partial<MarketItem> = {}): MarketItem => ({
  id: 'agency-1',
  sellerId: null,
  sellerName: 'Lilka',
  sellerAvatarUrl: null,
  type: 'agency',
  title: 'Delivery Agency',
  description: 'A complete delivery graph',
  tags: ['delivery'],
  price: 0,
  currency: 'usd',
  status: 'published',
  downloadCount: 12,
  createdAt: new Date(0).toISOString(),
  publishedAt: null,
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

  it('keeps category navigation and installation feedback available in the compact catalog', async () => {
    let category = '',
      back = 0;
    const categories = [
      { id: 'discover', label: 'Descobrir', count: 8 },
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
    expect(picker.getAttribute('aria-label')).toBe('Categoria do Marketplace');
    expect([...picker.options].map((option) => option.text)).toEqual(['Descobrir (8)', 'Plugins (1)']);
    await act(async () => {
      picker.value = 'plugin';
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(category).toBe('plugin');
    expect(container.textContent).toContain('Checkout cancelado');
    expect(container.textContent).toContain('Instalando pacote');
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Falha no download');
    expect(container.textContent).not.toContain('Voltar ao catálogo');
    await act(async () => root.render(<MarketplaceCompactNavigation {...props} category="plugin" selected />));
    expect(container.querySelector('select')?.value).toBe('plugin');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
    const button = [...container.querySelectorAll('button')].find((element) => element.textContent?.includes('Voltar ao catálogo'))!;
    await act(async () => button.click());
    expect(back).toBe(1);
  });

  it('announces checkout cancellation when no catalog item is selected', async () => {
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
          onPublish={() => undefined}
        />,
      ),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Checkout cancelado');
    expect(container.textContent).toContain('Nenhum pacote selecionado');
  });

  it('renders browse results and propagates search and detail selection', async () => {
    let selected = '';
    await act(async () =>
      root.render(
        <MarketplaceExplorer
          items={[item()]}
          selectedId={null}
          isLoading={false}
          hasError={false}
          sort="recent"
          onSortChange={() => undefined}
          search=""
          onSearchChange={() => undefined}
          onSelect={(id) => (selected = id)}
          onPublish={() => undefined}
          onReload={() => undefined}
          sourceWarnings={[]}
        />,
      ),
    );
    expect(container.textContent).toContain('Delivery Agency');
    expect((container.querySelector('input') as HTMLInputElement).placeholder).toContain('Buscar pacote');
    const resultButton = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Delivery Agency'));
    await act(async () => resultButton?.click());
    expect(selected).toBe('agency-1');

    await act(async () =>
      root.render(
        <MarketplaceExplorer
          items={[]}
          selectedId={null}
          isLoading={false}
          hasError={false}
          sort="recent"
          onSortChange={() => undefined}
          search="missing"
          onSearchChange={() => undefined}
          onSelect={() => undefined}
          onPublish={() => undefined}
          onReload={() => undefined}
          sourceWarnings={[]}
        />,
      ),
    );
    expect(container.textContent).toContain('Nenhum resultado');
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
            sort="recent"
            onSortChange={() => undefined}
            search=""
            onSearchChange={() => undefined}
            onSelect={(id) => {
              selected = id;
            }}
            onPublish={() => undefined}
            onReload={() => undefined}
            sourceWarnings={[]}
          />,
        ),
      );
    await render(true);
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Atualizando catálogo pago…');
    const result = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Delivery Agency'));
    await act(async () => result!.click());
    expect(selected).toBe('agency-1');
    await render(false);
    expect(container.textContent).not.toContain('Atualizando catálogo pago…');
    expect(container.textContent).toContain('Delivery Agency');
  });

  it('keeps paid results selectable while the Git catalog is loading', async () => {
    let selected = '';
    await act(async () =>
      root.render(
        <MarketplaceExplorer
          items={[item({ id: 'paid-tool', type: 'tool', title: 'Available paid tool', price: 150 })]}
          selectedId={null}
          isLoading={true}
          isPaidLoading={false}
          hasError={false}
          sort="recent"
          onSortChange={() => undefined}
          search=""
          onSearchChange={() => undefined}
          onSelect={(id) => {
            selected = id;
          }}
          onPublish={() => undefined}
          onReload={() => undefined}
          sourceWarnings={[]}
        />,
      ),
    );
    expect(container.textContent).toContain('Available paid tool');
    expect(container.textContent).toContain('Carregando catálogo');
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
          sort="recent"
          onSortChange={() => undefined}
          search=""
          onSearchChange={() => undefined}
          onSelect={() => undefined}
          onPublish={() => undefined}
          onReload={() => {
            reloads++;
          }}
          sourceWarnings={['O catálogo pago está indisponível; itens públicos continuam disponíveis.']}
        />,
      ),
    );
    expect(container.textContent).toContain('Delivery Agency');
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Tentar atualizar catálogos novamente'));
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
    expect(container.textContent).toContain('etapas declaradas pelo autor');
    expect(container.textContent).not.toContain('Research');
    expect(container.textContent).not.toContain('Draft');
    expect(container.querySelector('svg[role="img"]')).toBeNull();
  });

  it('shows install, update, remove and recoverable failure states', async () => {
    const actions: string[] = [];
    const render = async (selectedItem: MarketItem) =>
      act(async () =>
        root.render(
          <MarketplaceContentArea
            selectedItem={selectedItem}
            category={'agency' as never}
            isInstalling={false}
            installError="Falha de rede"
            onInstall={() => actions.push('install')}
            onRemove={() => actions.push('remove')}
            onPreview={() => actions.push('preview')}
            onPublish={() => undefined}
          />,
        ),
      );

    await render(item());
    expect(container.textContent).toContain('Os detalhes públicos do fluxo não estão disponíveis neste catálogo.');
    expect(container.textContent).not.toContain('Research');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Falha de rede');
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Instalar'))?.click());

    await render(item({ installed: true, versionChangeAvailable: true, removalTarget: { kind: 'tool', projectId: 'project-1', ref: 'agency-1' } }));
    const update = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Trocar versão'));
    expect(update).toBeTruthy();
    await act(async () => update?.click());

    await render(item({ installed: true, removalTarget: { kind: 'tool', projectId: 'project-1', ref: 'agency-1' } }));
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Remover'))?.click());
    expect(actions).toEqual(['install', 'install', 'remove']);
  });
});
