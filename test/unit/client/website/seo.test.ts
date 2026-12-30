import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { applyPageSeo, applyPaperArticleSeo, getPageSeo, normalizeWebsitePath } from '@/client/website/seo';

function withDom(url: string, run: () => void) {
  const browser = new Window({ url });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
  };
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
  });
  try {
    run();
  } finally {
    Object.assign(globalThis, previous);
  }
}

describe('website SEO and bilingual routing', () => {
  it('normalizes trailing slashes, aliases, and unknown paths per locale', () => {
    expect(normalizeWebsitePath('/privacy/')).toBe('/privacy');
    expect(normalizeWebsitePath('/lilka/')).toBe('/');
    expect(normalizeWebsitePath('/pt/lilka/')).toBe('/pt');
    expect(normalizeWebsitePath('/pt/company/')).toBe('/pt/company');
    expect(normalizeWebsitePath('/pt/privacy')).toBe('/privacy');
    expect(normalizeWebsitePath('/unknown')).toBe('/');
    expect(normalizeWebsitePath('/pt/unknown')).toBe('/pt');
  });

  it('marks /cla as a noindex alias of /contribute with no hreflang on EN-only legal pages', () => {
    const contribute = getPageSeo('/contribute');
    const cla = getPageSeo('/cla');

    expect(contribute.canonicalPath).toBe('/contribute');
    expect(cla.canonicalPath).toBe('/contribute');
    expect(cla.noindex).toBe(true);
    expect(contribute.alternates).toBeUndefined();
  });

  it('updates document metadata for EN-only legal pages and strips stale hreflang tags', () => {
    withDom('https://lilka.tech/privacy', () => {
      applyPageSeo('/pt');
      applyPageSeo('/privacy');

      expect(document.title).toBe('Privacy policy | Lilka');
      expect(document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')).toBe('Lilka');
      expect(document.documentElement.lang).toBe('en');
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://lilka.tech/privacy');
      expect(document.querySelector('meta[property="og:locale"]')?.getAttribute('content')).toBe('en_US');
      expect(document.querySelector('meta[property="og:locale:alternate"]')).toBeNull();
      expect(document.querySelectorAll('link[rel="alternate"][hreflang]')).toHaveLength(0);
      expect(document.getElementById('lilka-structured-data')).toBeNull();
    });
  });

  it('publishes bilingual metadata and hreflang for EN root and /pt landing and company routes', () => {
    for (const [path, lang, ogLocale, canonical] of [
      ['/', 'en', 'en_US', 'https://lilka.tech'],
      ['/pt', 'pt-BR', 'pt_BR', 'https://lilka.tech/pt'],
    ] as const) {
      withDom(`https://lilka.tech${path}`, () => {
        applyPageSeo(path);
        expect(document.documentElement.lang).toBe(lang);
        expect(document.querySelector('meta[property="og:locale"]')?.getAttribute('content')).toBe(ogLocale);
        expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(canonical);
        expect(document.getElementById('lilka-structured-data')?.textContent).toContain('"@type":"SoftwareApplication"');
        expect(document.getElementById('lilka-structured-data')?.textContent).toContain('"softwareVersion":"0.2.0"');
        expect(document.querySelector('link[rel="alternate"][hreflang="en"]')?.getAttribute('href')).toBe('https://lilka.tech');
        expect(document.querySelector('link[rel="alternate"][hreflang="pt-BR"]')?.getAttribute('href')).toBe('https://lilka.tech/pt');
        expect(document.querySelector('link[rel="alternate"][hreflang="x-default"]')?.getAttribute('href')).toBe('https://lilka.tech');
      });
    }

    withDom('https://lilka.tech/pt/company', () => {
      applyPageSeo('/pt/company');
      expect(document.documentElement.lang).toBe('pt-BR');
      expect(document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')).toBe('Lilka Tech');
      expect(document.getElementById('lilka-structured-data')?.textContent).toContain('"@type":"Organization"');
      expect(document.querySelector('link[rel="alternate"][hreflang="en"]')?.getAttribute('href')).toBe('https://lilka.tech/company');
      expect(document.querySelector('link[rel="alternate"][hreflang="pt-BR"]')?.getAttribute('href')).toBe('https://lilka.tech/pt/company');
    });
  });

  it('keeps /papers and /pt/papers noindex and emits alternate hreflang for paired articles', () => {
    for (const [path, lang] of [
      ['/papers', 'en'],
      ['/pt/papers', 'pt-BR'],
    ] as const) {
      withDom(`https://lilka.tech${path}`, () => {
        applyPageSeo(path);
        expect(document.documentElement.lang).toBe(lang);
        expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, follow');
        expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://lilka.tech${path}`);
      });
    }

    withDom('https://lilka.tech/papers/harness-as-a-model-multiplier', () => {
      applyPaperArticleSeo({
        slug: 'harness-as-a-model-multiplier',
        title: 'Harness as a model multiplier',
        description: 'Turning process into rules.',
        locale: 'en',
        alternateLocales: [{ locale: 'pt-BR', slug: 'harness-como-multiplicador-de-modelos' }],
      });
      expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, follow');
      expect(document.querySelector('link[rel="alternate"][hreflang="pt-BR"]')?.getAttribute('href')).toBe(
        'https://lilka.tech/pt/papers/harness-como-multiplicador-de-modelos',
      );
      expect(document.querySelector('link[rel="alternate"][hreflang="x-default"]')?.getAttribute('href')).toBe(
        'https://lilka.tech/papers/harness-as-a-model-multiplier',
      );
    });
  });
});
