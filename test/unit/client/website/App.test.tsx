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

  it('links to the source repository and public contact addresses', () => {
    const html = renderHome();

    expect(html).toContain('href="https://github.com/Lilka-Tech/lilka"');
    expect(html).toContain('href="https://github.com/Lilka-Tech/lilka#readme"');
    expect(html).toContain('href="mailto:contact@lilka.tech"');
    expect(html).toContain('href="mailto:support@lilka.tech"');
    expect(html).toContain('href="mailto:contact@lilka.tech?subject=Lilka%20Cloud%20Pro"');
    expect(html).toContain('href="mailto:contact@lilka.tech?subject=Lilka%20for%20Teams"');
  });

  it('makes the header download CTA download the macOS release directly', () => {
    process.env.VITE_LILKA_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.dmg';
    const html = renderHome();

    expect(html).not.toContain('href="#download"');
    expect(html).toContain('<a class="button button-small" href="https://downloads.lilka.test/lilka.dmg"');
    expect(html).toContain('Download for macOS · Apple Silicon');
    expect(html).toContain('macOS requires Apple Silicon');
    expect(html).toContain('Windows 10/11');
  });

  it('publishes the Cloud Pro price', () => {
    const html = renderHome();

    expect(html).toContain('$39 / month');
    expect(html).toContain('Get Cloud Pro');
    expect(html).toContain('Contact us');
  });

  it('communicates the product literally before the detailed tour', () => {
    const html = renderHome();

    expect(html).toContain('Lilka is a source-available desktop app for building, orchestrating and sharing AI agents.');
    expect(html).toContain('href="#demo"');
    expect(html).toContain('See a real agent system, end to end.');
    expect(html).toContain('Real desktop interface');
    expect(html).toContain('Source available');
    expect(html.toLowerCase()).not.toContain('open source');
    expect(html.toLowerCase()).not.toContain('github stars');
    expect(html.toLowerCase()).not.toContain('contributors');
  });

  it('orders the homepage from hero and demo through comparison, pricing and FAQ', () => {
    const html = renderHome();
    const orderedIds = ['id="inicio"', 'id="demo"', 'id="product"', 'id="why-lilka"', 'id="pricing"', 'id="faq"'];
    const positions = orderedIds.map((id) => html.indexOf(id));

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
  });

  it('includes category comparison and factual FAQ answers', () => {
    const html = renderHome();

    expect(html).toContain('Code-first frameworks');
    expect(html).toContain('General AI chats');
    expect(html).toContain('Do my project data leave my machine?');
    expect(html).toContain('Prompts and inputs may be sent to the AI provider you choose');
    expect(html).toContain('Do I need my own AI API key?');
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
    expect(document).toContain('<title>Lilka — The desktop workspace for visible AI agents</title>');
    expect(document).toContain('name="description" content="Build, orchestrate and share AI agents in a source-available desktop workspace');
    expect(document).toContain('property="og:title" content="Lilka — The desktop workspace for visible AI agents"');
    expect(document).toContain('property="og:image" content="https://lilka.tech/images/lilka-memory-flow-current.png"');
  });
});
