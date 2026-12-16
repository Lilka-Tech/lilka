import { afterEach, describe, expect, it } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { App } from '@/client/website/App';
import { landingCopy, landingSectionOrder } from '@/client/website/copy/landing.pt';
import { tourScenes } from '@/client/website/landing-media';

const ORIGINAL_ENV = {
  app: process.env.VITE_LILKA_APP_URL,
  mac: process.env.VITE_LILKA_DOWNLOAD_URL,
  windows: process.env.VITE_LILKA_WINDOWS_DOWNLOAD_URL,
  linux: process.env.VITE_LILKA_LINUX_DOWNLOAD_URL,
};

function renderAt(path: string) {
  process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
}

function renderLilka() {
  return renderAt('/lilka');
}

describe('website App routes', () => {
  afterEach(() => {
    for (const [name, value] of Object.entries({
      VITE_LILKA_APP_URL: ORIGINAL_ENV.app,
      VITE_LILKA_DOWNLOAD_URL: ORIGINAL_ENV.mac,
      VITE_LILKA_WINDOWS_DOWNLOAD_URL: ORIGINAL_ENV.windows,
      VITE_LILKA_LINUX_DOWNLOAD_URL: ORIGINAL_ENV.linux,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it('renders the Lilka Tech company home with links to both products', () => {
    const html = renderAt('/');

    expect(html).toContain('Software and AI systems that do the work.');
    expect(html).toContain('href="/lilka"');
    expect(html).toContain('contact@lilka.tech');
    expect((html.match(/<h1/g) || []).length).toBe(1);
  });

  it('renders download links with the configured URLs on /lilka', () => {
    process.env.VITE_LILKA_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.dmg';
    process.env.VITE_LILKA_WINDOWS_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.exe';
    process.env.VITE_LILKA_LINUX_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.AppImage';
    const html = renderLilka();

    expect(html).toContain('href="https://downloads.lilka.test/lilka.dmg"');
    expect(html).toContain('href="https://downloads.lilka.test/lilka.exe"');
    expect(html).toContain('href="https://downloads.lilka.test/lilka.AppImage"');
  });

  it('follows the 8-section narrative order with real product tours', () => {
    const html = renderLilka();
    const positions = landingSectionOrder.map((id) => html.indexOf(`id="${id}"`));
    expect(landingSectionOrder).toEqual(['top', 'pilares', 'contexto', 'agencias', 'tools', 'dotagents', 'comparativo', 'download']);
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect((html.match(/<video/g) || []).length).toBe(4);
    for (const scene of tourScenes) {
      expect(html).toContain(`src="/assets/tours/${scene}.mp4"`);
      expect(html).toContain(`poster="/assets/tours/${scene}.jpg"`);
    }
    expect(html).toContain('type="video/webm"');
    expect(html).toContain('playsInline=""');
    expect(html).toContain(landingCopy.tourNote);
    expect(html).toContain(landingCopy.hero.title);
    expect(html).toContain('GrokBot');
    expect(html).toContain(landingCopy.agencies.jab);
    expect(html).toContain('.agents/');
    expect(html).toContain('~/.agents/');
    expect(html).not.toContain('Katec');
    expect(html).not.toContain('assets/motion/');
    expect(html).not.toContain('id="remotion"');
  });

  it('shows a real app screenshot in the hero, with no conceptual water scene or run ledger', () => {
    const html = renderLilka();
    expect(html).toContain(landingCopy.hero.title);
    expect(html).toContain('hero-screenshot');
    expect(html).toContain('src="/assets/tours/transparency.jpg"');
    expect(html).not.toContain('water-scene');
    expect(html).not.toContain('hero-ledger');
    expect(html).not.toContain('Where do invoice totals get rounded?');
  });

  it('bundles provenance metadata for every product tour', async () => {
    for (const scene of tourScenes) {
      const metadata = JSON.parse(await Bun.file(new URL(`../../../../src/client/website/public/assets/tours/${scene}.json`, import.meta.url)).text());
      expect(metadata.source).toBe('real UI screencast');
      expect(metadata.generator).toBe('src/infrastructure/repo/scripts/website/tours/record.mjs');
      expect(metadata.durationSeconds).toBeGreaterThan(6);
      expect(Object.keys(metadata.sha256).sort()).toEqual(['mp4', 'poster', 'webm']);
    }
  });

  it('provides narrative navigation, product navigation and a security link', () => {
    const html = renderLilka();
    expect(html).toContain(`href="#${landingCopy.pillars.id}"`);
    expect(html).toContain(`href="#${landingCopy.context.id}"`);
    expect(html).toContain(`href="#${landingCopy.agencies.id}"`);
    expect(html).toContain(`href="#${landingCopy.tools.id}"`);
    expect(html).toContain(`href="#${landingCopy.dotagents.id}"`);
    expect(html).toContain('href="https://github.com/Lilka-Tech/lilka#readme"');
    expect(html).toContain('href="/security"');
    expect(html).toContain('href="/"');
    expect(html).toContain(landingCopy.download.button);
  });

  it('renders expanded legal pages with table of contents and cross-links', () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';

    const privacy = renderAt('/privacy');
    expect(privacy).toContain('Privacy at Lilka');
    expect(privacy).toContain('At a glance');
    expect(privacy).toContain('Contents');
    expect(privacy).toContain('Work and Harness');
    expect(privacy).toContain('href="/retention"');
    expect(privacy).toContain('href="mailto:contact@lilka.tech"');
    expect(privacy).toContain('~/.config/lilkatech/lilka/');

    const retention = renderAt('/retention');
    expect(retention).toContain('Data retention and deletion');
    expect(retention).toContain('legal-table');
    expect(retention).toContain('30 days');
    expect(retention).toContain('legal hold');

    const terms = renderAt('/terms');
    expect(terms).toContain('Lilka Terms');
    expect(terms).toContain('Elastic License 2.0');
    expect(terms).toContain('Related documents');
  });

  it('renders the contribution agreement and real contributor attribution', () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test';
    for (const path of ['/contribute', '/cla']) {
      const html = renderAt(path);
      expect(html).toContain('Record your acceptance on the PR');
      expect(html).toContain('No acceptance recorded on this page.');
      expect(html).toContain('SHA-256:');
      expect(html).toContain('disabled');
    }
    const credits = renderAt('/contributors');
    expect(credits).toContain('Caleul Raposo Caixeta');
    expect(credits).toContain('https://github.com/Caleul');
  });

  it('links footer legal pages from the company home', () => {
    const html = renderAt('/');

    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/retention"');
    expect(html).toContain('href="/terms"');
    expect(html).toContain('Data retention');
  });

  it('publishes English SEO metadata that matches the company home positioning', async () => {
    const document = await Bun.file(new URL('../../../../src/client/website/index.html', import.meta.url)).text();

    expect(document).toContain('<html lang="en">');
    expect(document).toContain('<title>Lilka Tech — Software and AI systems that do the work</title>');
    expect(document).toContain('name="description" content="Lilka Tech builds custom software');
    expect(document).toContain('property="og:title" content="Lilka Tech — Software and AI systems that do the work"');
    expect(document).toContain('property="og:image" content="https://lilka.tech/assets/tours/transparency.jpg"');
    expect(document).toContain('rel="canonical" href="https://lilka.tech/"');
    expect(document).toContain('name="twitter:card" content="summary_large_image"');
    expect(document).toContain('href="/sitemap.xml"');
  });

  it('ships crawlable robots.txt and sitemap.xml', async () => {
    const robots = await Bun.file(new URL('../../../../src/client/website/public/robots.txt', import.meta.url)).text();
    const sitemap = await Bun.file(new URL('../../../../src/client/website/public/sitemap.xml', import.meta.url)).text();

    expect(robots).toContain('Sitemap: https://lilka.tech/sitemap.xml');
    expect(sitemap).toContain('<loc>https://lilka.tech/lilka</loc>');
    expect(sitemap).toContain('<loc>https://lilka.tech/privacy</loc>');
    expect(sitemap).toContain('<loc>https://lilka.tech/contributors</loc>');
    expect(sitemap).not.toContain('<loc>https://lilka.tech/cla</loc>');
  });
});
