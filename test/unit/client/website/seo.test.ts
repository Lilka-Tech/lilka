import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { applyPageSeo, getPageSeo, normalizeWebsitePath } from '@/client/website/seo';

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

describe('website SEO', () => {
  it('normalizes trailing slashes and unknown paths', () => {
    expect(normalizeWebsitePath('/privacy/')).toBe('/privacy');
    expect(normalizeWebsitePath('/lilka/')).toBe('/lilka');
    expect(normalizeWebsitePath('/unknown')).toBe('/');
  });

  it('marks /cla as a noindex alias of /contribute', () => {
    const contribute = getPageSeo('/contribute');
    const cla = getPageSeo('/cla');

    expect(contribute.canonicalPath).toBe('/contribute');
    expect(cla.canonicalPath).toBe('/contribute');
    expect(cla.noindex).toBe(true);
  });

  it('updates document metadata for legal pages', () => {
    withDom('https://lilka.tech/privacy', () => {
      applyPageSeo('/privacy');

      expect(document.title).toBe('Privacy policy — Lilka');
      expect(document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')).toBe('Lilka');
      expect(document.documentElement.lang).toBe('en');
      expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toContain('lilka.tech');
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://lilka.tech/privacy');
      expect(document.querySelector('meta[property="og:locale"]')?.getAttribute('content')).toBe('en_US');
      expect(document.getElementById('lilka-structured-data')).toBeNull();
    });
  });

  it('publishes organization structured data on the company page', () => {
    withDom('https://lilka.tech/company', () => {
      applyPageSeo('/company');

      const structuredData = document.getElementById('lilka-structured-data')?.textContent;
      expect(structuredData).toContain('"@type":"Organization"');
      expect(structuredData).toContain('"@type":"WebSite"');
      expect(structuredData).not.toContain('"@type":"SoftwareApplication"');
      expect(document.title).toContain('Lilka Tech');
      expect(document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')).toBe('Lilka Tech');
      expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    });
  });

  it('publishes software application structured data on the root and /lilka landing routes', () => {
    for (const path of ['/', '/lilka']) {
      withDom(`https://lilka.tech${path}`, () => {
        applyPageSeo(path);

        expect(document.title).toBe('Lilka | Um sistema vivo para trabalho real');
        expect(document.documentElement.lang).toBe('pt-BR');
        expect(document.querySelector('meta[property="og:locale"]')?.getAttribute('content')).toBe('pt_BR');
        expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(path === '/' ? 'https://lilka.tech' : 'https://lilka.tech/lilka');
        expect(document.getElementById('lilka-structured-data')?.textContent).toContain('"@type":"SoftwareApplication"');
        expect(document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')).toBe('Lilka');
      });
    }
  });

  it('marks /papers and /papers/:slug as pt-BR noindex routes during local preview', () => {
    expect(normalizeWebsitePath('/papers/')).toBe('/papers');
    expect(normalizeWebsitePath('/papers/harness-como-multiplicador-de-modelos/')).toBe('/papers/harness-como-multiplicador-de-modelos');

    for (const path of ['/papers', '/papers/harness-como-multiplicador-de-modelos']) {
      withDom(`https://lilka.tech${path}`, () => {
        applyPageSeo(path);

        expect(document.documentElement.lang).toBe('pt-BR');
        expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, follow');
        expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://lilka.tech${path}`);
      });
    }
  });
});
