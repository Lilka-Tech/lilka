import { afterEach, describe, expect, it } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { App } from '@/client/website/App';
import { landingCopy, landingSectionOrder } from '@/client/website/copy/landing.en';
import { runLedger } from '@/client/website/copy/run-ledger.generated';
import { tourScenes } from '@/client/website/landing-media';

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

  it('follows the narrative section order with product tours and cloud coming soon', () => {
    const html = renderHome();
    const positions = landingSectionOrder.map((id) => html.indexOf(`id="${id}"`));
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
    expect(html).toContain(landingCopy.transparency.plugins.emphasis);
    expect(html).toContain('Your agent doesn');
    expect(html).toContain('need a group chat');
    expect(html).toContain(landingCopy.cloud.badge);
    expect(html).not.toContain('assets/motion/');
    expect(html).not.toContain('id="remotion"');
  });

  it('opens with the real run ledger from the demo conversation', () => {
    const html = renderHome();
    expect(runLedger.calls.length).toBeGreaterThan(5);
    expect(runLedger.calls.every((call) => call.durationMs > 0 && call.offsetMs >= 0)).toBe(true);
    expect(html).toContain(runLedger.title);
    expect(html).toContain(runLedger.calls[0].tool);
    expect(html).toContain(landingCopy.hero.ledger.summary(runLedger.calls.length, runLedger.totalSeconds));
    expect(html).toContain(landingCopy.hero.ledger.verdictLabel);
  });

  it('bundles provenance metadata for every product tour', async () => {
    for (const scene of tourScenes) {
      const metadata = JSON.parse(await Bun.file(new URL(`../../../../src/client/website/public/assets/tours/${scene}.json`, import.meta.url)).text());
      expect(metadata.source).toBe('real UI screencast');
      expect(metadata.generator).toBe('scripts/website/tours/record.mjs');
      expect(metadata.durationSeconds).toBeGreaterThan(6);
      expect(Object.keys(metadata.sha256).sort()).toEqual(['mp4', 'poster', 'webm']);
    }
  });

  it('provides narrative navigation and a cloud notify link', () => {
    const html = renderHome();
    expect(html).toContain(`href="#${landingCopy.transparency.id}"`);
    expect(html).toContain(`href="#${landingCopy.agencies.id}"`);
    expect(html).toContain('href="https://github.com/Lilka-Tech/lilka#readme"');
    expect(html).toContain('href="mailto:contact@lilka.tech?subject=Lilka%20Cloud"');
    expect(html).toContain(landingCopy.download.button);
  });

  it('renders expanded legal pages with table of contents and cross-links', () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';

    const privacy = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/privacy'] }, createElement(App)));
    expect(privacy).toContain('Privacy at Lilka');
    expect(privacy).toContain('At a glance');
    expect(privacy).toContain('Contents');
    expect(privacy).toContain('Work and Harness');
    expect(privacy).toContain('href="/retention"');
    expect(privacy).toContain('href="mailto:contact@lilka.tech"');

    const retention = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/retention'] }, createElement(App)));
    expect(retention).toContain('Data retention and deletion');
    expect(retention).toContain('legal-table');
    expect(retention).toContain('30 days');
    expect(retention).toContain('legal hold');

    const terms = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/terms'] }, createElement(App)));
    expect(terms).toContain('Lilka Terms');
    expect(terms).toContain('Elastic License 2.0');
    expect(terms).toContain('Related documents');
  });

  it('renders the contribution agreement and real contributor attribution', () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test';
    const render = (path: string) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
    for (const path of ['/contribute', '/cla']) {
      const html = render(path);
      expect(html).toContain('Record your acceptance on the PR');
      expect(html).toContain('No acceptance recorded on this page.');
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
    expect(document).toContain('<title>Lilka — See what your agents actually do</title>');
    expect(document).toContain('name="description" content="Design, run, and improve AI agents with full visibility');
    expect(document).toContain('property="og:title" content="Lilka — See what your agents actually do"');
    expect(document).toContain('property="og:image" content="https://lilka.tech/assets/tours/transparency.jpg"');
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
