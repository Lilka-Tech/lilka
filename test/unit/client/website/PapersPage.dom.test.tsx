import { afterEach, describe, expect, it } from 'bun:test';
import { extractMarkdownHeadings, slugifyHeading } from '@/client/website/lib/paper-markdown';
import type { PaperDetail, PaperSummary } from '@/client/website/lib/papers-api';
import { act, renderWithProviders, useClientDom } from '../../../harnesses/client-dom.harness';

const ORIGINAL_ENV = {
  app: process.env.VITE_LILKA_APP_URL,
  api: process.env.VITE_LILKA_API_URL,
};
const ORIGINAL_FETCH = globalThis.fetch;

const SAMPLE_PAPERS: PaperSummary[] = [
  {
    id: 'paper-1',
    slug: 'harness-como-multiplicador-de-modelos',
    title: 'Harness como multiplicador de modelos: transformando processo em regra',
    subtitle: 'Transformando processo em regra executável para elevar modelos econômicos ao patamar frontier.',
    summary: 'Com o harness certo, modelos fracos entregam resultados equivalentes aos modelos de ponta com melhor custo-benefício.',
    category: 'Pesquisa',
    badge: 'Working Paper · Benchmarks em andamento',
    tags: ['Harness', 'Benchmarks'],
    authors: ['Caleul Raposo', 'Lilka Research'],
    status: 'published',
    readingTimeMinutes: 6,
    featured: true,
    hasBenchmarks: true,
    benchmarkStatus: 'pending',
    publishedAt: '2026-12-22T12:00:00.000Z',
    updatedAt: '2026-12-22T12:00:00.000Z',
  },
  {
    id: 'paper-2',
    slug: 'processos-e-pessoas-na-era-da-ia',
    title: 'Processos e pessoas na era da IA: revisitando os 3 Ps da gestão',
    subtitle: 'Processo virou gerenciar IA, produto é afinidade e pessoas viraram o centro.',
    summary: 'Na era da IA, processo ficou fácil e quem tem coragem e vontade se destaca milhões de vezes.',
    category: 'Perspectiva',
    badge: 'Ensaio',
    tags: ['Gestão', '3 Ps'],
    authors: ['Caleul Raposo', 'Lilka Tech'],
    status: 'published',
    readingTimeMinutes: 5,
    featured: false,
    hasBenchmarks: false,
    benchmarkStatus: null,
    publishedAt: '2026-12-21T12:00:00.000Z',
    updatedAt: '2026-12-21T12:00:00.000Z',
  },
];

const SAMPLE_PAPER_DETAIL: PaperDetail = {
  ...SAMPLE_PAPERS[0],
  createdAt: '2026-12-22T12:00:00.000Z',
  bodyMarkdown:
    '## Transformar processo em regra\n\nTexto explicando **Lines & Stations**.\n\n| Dimensão | Resultado |\n| --- | --- |\n| Custo | Menor |\n\n### Custo-benefício\n\nMais tokens em modelo econômico ainda fecham a conta.',
  benchmarks: {
    status: 'pending',
    headline: 'Bateria experimental em preparação',
    methodologyNote: 'Os números reais entram após a execução da bateria noutra thread.',
    plannedSuites: ['Terminal-Bench 2.0', 'SWE-bench Verified'],
    metricsTracked: ['pass@1', 'Custo USD'],
    entries: [
      {
        model: 'Modelo econômico',
        harness: 'Lilka Harness',
        suite: 'Bateria combinada',
        score: 'Aguardando coleta',
        costUsd: 'Aguardando',
      },
    ],
  },
};

function restoreGlobals() {
  globalThis.fetch = ORIGINAL_FETCH;
  if (ORIGINAL_ENV.app === undefined) delete process.env.VITE_LILKA_APP_URL;
  else process.env.VITE_LILKA_APP_URL = ORIGINAL_ENV.app;
  if (ORIGINAL_ENV.api === undefined) delete process.env.VITE_LILKA_API_URL;
  else process.env.VITE_LILKA_API_URL = ORIGINAL_ENV.api;
}

function flushAsync() {
  return act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 15));
  });
}

describe('Paper markdown heading extraction', () => {
  it('extracts unique slugified heading ids and ignores fenced code blocks', () => {
    expect(slugifyHeading('Custo-benefício & Regra')).toBe('custo-beneficio-regra');
    const headings = extractMarkdownHeadings('## Seção Um\n```md\n## Ignorado\n```\n### Detalhe\n## Seção Um');
    expect(headings).toEqual([
      { id: 'secao-um', level: 2, text: 'Seção Um' },
      { id: 'detalhe', level: 3, text: 'Detalhe' },
      { id: 'secao-um-2', level: 2, text: 'Seção Um' },
    ]);
  });
});

describe('PapersPage and PaperDetailPage DOM behavior', () => {
  useClientDom();

  afterEach(restoreGlobals);

  it('renders featured and archived papers, filters by category, and handles API offline gracefully', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test';
    process.env.VITE_LILKA_API_URL = 'http://127.0.0.1:3001';

    let failOnce = true;
    globalThis.fetch = (async () => {
      if (failOnce) {
        failOnce = false;
        throw new Error('Failed to fetch');
      }
      return new Response(JSON.stringify({ papers: SAMPLE_PAPERS }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const { PapersPage } = await import('@/client/website/PapersPage');
    const view = await renderWithProviders(<PapersPage />, { reducedMotion: true });
    await flushAsync();

    // Error state appears with retry button when API is unreachable
    expect(view.container.textContent).toContain('API local de papers indisponível');
    const retryButton = view.container.querySelector('.papers-state-box button') as HTMLButtonElement;
    expect(retryButton).not.toBeNull();

    await act(async () => {
      retryButton.click();
    });
    await flushAsync();

    expect(view.container.querySelector('.papers-page.is-reduced')).not.toBeNull();
    expect(view.container.querySelectorAll('h1')).toHaveLength(1);
    expect(view.container.querySelector('.paper-featured-card')?.textContent).toContain('Harness como multiplicador de modelos');
    expect(view.container.querySelector('.papers-grid')?.textContent).toContain('3 Ps da gestão');

    // Category filter isolates Perspectiva
    const filterButtons = [...view.container.querySelectorAll('.papers-filter-btn')] as HTMLButtonElement[];
    const perspectivaBtn = filterButtons.find((btn) => btn.textContent === 'Perspectiva');
    expect(perspectivaBtn).toBeDefined();
    await act(async () => {
      perspectivaBtn?.click();
    });

    expect(view.container.querySelector('.paper-featured-card')).toBeNull();
    expect(view.container.querySelector('.papers-grid')?.textContent).toContain('3 Ps da gestão');
    expect(view.container.querySelector('.papers-grid')?.textContent).not.toContain('Harness como multiplicador de modelos');
    await view.unmount();
  });

  it('routes /papers/:slug via App, renders markdown prose, TOC, benchmarks slot, and updates noindex SEO', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test';
    process.env.VITE_LILKA_API_URL = 'http://127.0.0.1:3001';

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/v1/papers/harness-como-multiplicador-de-modelos')) {
        return new Response(JSON.stringify({ paper: SAMPLE_PAPER_DETAIL }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ papers: SAMPLE_PAPERS }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const { App } = await import('@/client/website/App');
    const view = await renderWithProviders(<App />, { route: '/papers/harness-como-multiplicador-de-modelos' });
    await flushAsync();

    expect(view.container.querySelector('h1')?.textContent).toContain('Harness como multiplicador de modelos');
    expect(view.container.querySelector('.paper-thesis-callout')?.textContent).toContain('melhor custo-benefício');
    expect(view.container.querySelector('#transformar-processo-em-regra')).not.toBeNull();
    expect(view.container.querySelector('#benchmarks')).not.toBeNull();
    expect(view.container.querySelector('#benchmarks')?.textContent).toContain('Aguardando execução da bateria');
    expect(view.container.querySelector('.paper-toc')?.textContent).toContain('Benchmarks');
    expect(view.container.querySelector('.paper-related-section')?.textContent).toContain('3 Ps da gestão');
    expect(document.title).toContain('Harness como multiplicador de modelos');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, follow');
    await view.unmount();
  });
});
