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
    expect(html).toContain('href="mailto:contact@lilka.tech"');
    expect(html).toContain('href="mailto:support@lilka.tech"');
    expect(html).toContain('href="mailto:team@lilka.tech"');
  });
});
