import { afterEach, describe, expect, it } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { App } from '@/client/website/App';

const ORIGINAL_APP_URL = process.env.VITE_LILKA_APP_URL;

function renderAppLinkHrefs(path: string) {
  const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));

  return Array.from(html.matchAll(/href="([^"]+)"/g), ([, href]) => href).filter((href) => href?.startsWith('https://app.lilka.test'));
}

describe('website App links', () => {
  afterEach(() => {
    if (ORIGINAL_APP_URL === undefined) delete process.env.VITE_LILKA_APP_URL;
    else process.env.VITE_LILKA_APP_URL = ORIGINAL_APP_URL;
  });

  it('renders home app links with the configured URL', () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';

    expect(renderAppLinkHrefs('/')).toMatchSnapshot();
  });

  it('renders pricing app links with the configured URL', () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';

    expect(renderAppLinkHrefs('/precos')).toMatchSnapshot();
  });
});
