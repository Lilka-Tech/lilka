import { afterEach, describe, expect, it } from 'bun:test';
import { extractMarkdownHeadings, slugifyHeading } from '@/client/website/lib/paper-markdown';
import type { PaperDetail, PaperSummary } from '@/client/website/lib/papers-api';
import { act, renderWithProviders, useClientDom } from '../../../harnesses/client-dom.harness';

const ORIGINAL_ENV = {
  app: process.env.VITE_LILKA_APP_URL,
  api: process.env.VITE_LILKA_API_URL,
};
const ORIGINAL_FETCH = globalThis.fetch;

const EN_PAPERS: PaperSummary[] = [
  {
    id: 'paper-en-1',
    slug: 'harness-as-a-model-multiplier',
    locale: 'en',
    translationKey: 'harness-multiplier',
    alternateLocales: [{ locale: 'pt-BR', slug: 'harness-como-multiplicador-de-modelos' }],
    title: 'Harness as a model multiplier: turning process into rules',
    subtitle: 'Moving discipline out of prompts into executable runtime rules.',
    summary: 'A well-designed harness helps smaller models reach frontier reliability at lower cost.',
    category: 'Research',
    badge: 'Working Paper · Benchmarks in progress',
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
    id: 'paper-en-2',
    slug: 'processes-and-people-in-the-ai-era',
    locale: 'en',
    translationKey: 'processes-and-people',
    alternateLocales: [{ locale: 'pt-BR', slug: 'processos-e-pessoas-na-era-da-ia' }],
    title: 'Processes and people in the AI era: revisiting the 3 Ps',
    subtitle: 'Process becomes managing AI; people sit at the center.',
    summary: 'Master your tools, delegate without losing understanding, and remove friction.',
    category: 'Perspective',
    badge: 'Essay',
    tags: ['Management', '3 Ps'],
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

const EN_DETAIL: PaperDetail = {
  ...EN_PAPERS[0],
  createdAt: '2026-12-22T12:00:00.000Z',
  bodyMarkdown: '## Turning process into rules\n\nText explaining **Lines and Stations**.\n\n### Cost trade-off\n\nLower effective cost per verified delivery.',
  benchmarks: {
    status: 'pending',
    headline: 'Experimental benchmark suite in preparation',
    methodologyNote: 'Real numbers appear once multi-repeat runs finish.',
    plannedSuites: ['Terminal-Bench 2.0'],
    metricsTracked: ['pass@1', 'USD'],
    entries: [{ model: 'Economical model', harness: 'Lilka Harness', suite: 'Combined', score: 'Pending collection', costUsd: 'Pending' }],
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
    const headings = extractMarkdownHeadings('## Section One\n```md\n## Ignored\n```\n### Detail\n## Section One');
    expect(headings).toEqual([
      { id: 'section-one', level: 2, text: 'Section One' },
      { id: 'detail', level: 3, text: 'Detail' },
      { id: 'section-one-2', level: 2, text: 'Section One' },
    ]);
  });
});

describe('PapersPage and PaperDetailPage bilingual DOM behavior', () => {
  useClientDom();

  afterEach(restoreGlobals);

  it('requests locale-scoped papers, filters categories, and recovers from offline API error', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test';
    process.env.VITE_LILKA_API_URL = 'http://127.0.0.1:3001';

    let seenUrl = '';
    let failOnce = true;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      seenUrl = String(input);
      if (failOnce) {
        failOnce = false;
        throw new Error('Failed to fetch');
      }
      return new Response(JSON.stringify({ papers: EN_PAPERS }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const { PapersPage } = await import('@/client/website/PapersPage');
    const view = await renderWithProviders(<PapersPage locale="en" />, { reducedMotion: true });
    await flushAsync();

    expect(seenUrl).toContain('/v1/papers?locale=en');
    expect(view.container.textContent).toContain('Papers API unavailable');
    const retryButton = view.container.querySelector('.papers-state-box button') as HTMLButtonElement;
    await act(async () => {
      retryButton.click();
    });
    await flushAsync();

    expect(view.container.querySelectorAll('h1')).toHaveLength(1);
    expect(view.container.querySelector('.paper-featured-card')?.textContent).toContain('Harness as a model multiplier');
    const filterButtons = [...view.container.querySelectorAll('.papers-filter-btn')] as HTMLButtonElement[];
    const perspectiveBtn = filterButtons.find((btn) => btn.textContent === 'Perspective');
    await act(async () => {
      perspectiveBtn?.click();
    });

    expect(view.container.querySelector('.paper-featured-card')).toBeNull();
    expect(view.container.querySelector('.papers-grid')?.textContent).toContain('3 Ps');
    await view.unmount();
  });

  it('wires alternateLocales slug into the header language switcher and applies noindex SEO on detail page', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test';
    process.env.VITE_LILKA_API_URL = 'http://127.0.0.1:3001';

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/v1/papers/harness-as-a-model-multiplier')) {
        return new Response(JSON.stringify({ paper: EN_DETAIL }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ papers: EN_PAPERS }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const { App } = await import('@/client/website/App');
    const view = await renderWithProviders(<App />, { route: '/papers/harness-as-a-model-multiplier' });
    await flushAsync();

    expect(view.container.querySelector('h1')?.textContent).toContain('Harness as a model multiplier');
    expect(view.container.querySelector('#turning-process-into-rules')).not.toBeNull();
    expect(view.container.querySelector('#benchmarks')?.textContent).toContain('Pending benchmark run');
    expect(view.container.querySelector('.lk-lang-switch a[href="/pt/papers/harness-como-multiplicador-de-modelos"]')).not.toBeNull();
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, follow');
    expect(document.querySelector('link[rel="alternate"][hreflang="pt-BR"]')?.getAttribute('href')).toBe(
      'https://lilka.tech/pt/papers/harness-como-multiplicador-de-modelos',
    );
    await view.unmount();
  });
});
