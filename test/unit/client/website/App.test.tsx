import { afterEach, describe, expect, it } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { App } from '@/client/website/App';

const ORIGINAL_ENV = {
  app: process.env.VITE_LILKA_APP_URL,
  mac: process.env.VITE_LILKA_DOWNLOAD_URL,
  windows: process.env.VITE_LILKA_WINDOWS_DOWNLOAD_URL,
};

function renderHome() {
  process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/'] }, createElement(App)));
}

describe('website App links', () => {
  afterEach(() => {
    for (const [name, value] of Object.entries({
      VITE_LILKA_APP_URL: ORIGINAL_ENV.app,
      VITE_LILKA_DOWNLOAD_URL: ORIGINAL_ENV.mac,
      VITE_LILKA_WINDOWS_DOWNLOAD_URL: ORIGINAL_ENV.windows,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it('renders download links with the configured URLs', () => {
    process.env.VITE_LILKA_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.dmg';
    process.env.VITE_LILKA_WINDOWS_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.exe';
    const html = renderHome();

    expect(html).toContain('href="https://downloads.lilka.test/lilka.dmg"');
    expect(html).toContain('href="https://downloads.lilka.test/lilka.exe"');
  });

  it('provides process navigation, cloud contact and a direct download CTA', () => {
    const html = renderHome();
    expect(html).toContain('href="#agencies"');
    expect(html).toContain('href="https://github.com/Lilka-Tech/lilka#readme"');
    expect(html).toContain('href="mailto:contact@lilka.tech?subject=Lilka%20Cloud"');
    expect(html).toContain('Download Lilka');
  });

  it('renders nine sections with explanatory motion and explicit provenance', () => {
    const html = renderHome();
    const ids = ['top', 'problem', 'agencies', 'visibility', 'permissions', 'sharing', 'cloud', 'remotion', 'download'];
    const positions = ids.map((id) => html.indexOf(`id="${id}"`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(html).toContain('Motion illustration');
    expect((html.match(/<video/g) || []).length).toBe(5);
    expect(html).toContain('type="video/webm"');
    expect(html).toContain('playsInline=""');
    expect(html).not.toContain('coming soon');
    expect(html).not.toContain('window-chrome');
  });

  it('renders expanded legal pages with table of contents and cross-links', () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';

    const privacy = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/privacy'] }, createElement(App)));
    expect(privacy).toContain('Privacidade no Lilka');
    expect(privacy).toContain('Em resumo');
    expect(privacy).toContain('Índice');
    expect(privacy).toContain('Work e Harness');
    expect(privacy).toContain('href="/retention"');
    expect(privacy).toContain('href="mailto:contact@lilka.tech"');

    const retention = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/retention'] }, createElement(App)));
    expect(retention).toContain('Retenção e exclusão de dados');
    expect(retention).toContain('legal-table');
    expect(retention).toContain('30 dias');
    expect(retention).toContain('legal hold');

    const terms = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/terms'] }, createElement(App)));
    expect(terms).toContain('Termos do Lilka');
    expect(terms).toContain('Elastic License 2.0');
    expect(terms).toContain('Documentos relacionados');
  });

  it('renders the contribution agreement and real contributor attribution', () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test';
    const render = (path: string) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
    for (const path of ['/contribute', '/cla']) {
      const html = render(path);
      expect(html).toContain('Registre seu aceite no PR');
      expect(html).toContain('Nenhum aceite registrado nesta página.');
      expect(html).toContain('SHA-256:');
      expect(html).toContain('disabled');
    }
    const credits = render('/contributors');
    expect(credits).toContain('Caleul Raposo Caixeta');
    expect(credits).toContain('https://github.com/Caleul');
  });

  it('links footer legal pages from the homepage', () => {
    const html = renderHome();

    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/retention"');
    expect(html).toContain('href="/terms"');
    expect(html).toContain('Data retention');
  });

  it('publishes English SEO metadata that matches the homepage positioning', async () => {
    const document = await Bun.file(new URL('../../../../src/client/website/index.html', import.meta.url)).text();

    expect(document).toContain('<html lang="en">');
    expect(document).toContain('<title>Lilka — Your agent needs a process</title>');
    expect(document).toContain('name="description" content="Lilka lets you design the exact steps your AI takes');
    expect(document).toContain('property="og:title" content="Lilka — Your agent needs a process"');
    expect(document).toContain('property="og:image" content="https://lilka.tech/assets/motion/section-01-hero.png"');
    expect(document).toContain('rel="canonical" href="https://lilka.tech/"');
    expect(document).toContain('name="twitter:card" content="summary_large_image"');
    expect(document).toContain('href="/sitemap.xml"');
  });

  it('ships crawlable robots.txt and sitemap.xml', async () => {
    const robots = await Bun.file(new URL('../../../../src/client/website/public/robots.txt', import.meta.url)).text();
    const sitemap = await Bun.file(new URL('../../../../src/client/website/public/sitemap.xml', import.meta.url)).text();

    expect(robots).toContain('Sitemap: https://lilka.tech/sitemap.xml');
    expect(sitemap).toContain('<loc>https://lilka.tech/privacy</loc>');
    expect(sitemap).toContain('<loc>https://lilka.tech/contributors</loc>');
    expect(sitemap).not.toContain('<loc>https://lilka.tech/cla</loc>');
  });
});
