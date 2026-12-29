import { afterEach, describe, expect, it } from 'bun:test';
import { act, renderWithProviders, useClientDom } from '../../../harnesses/client-dom.harness';

const ORIGINAL_ENV = {
  app: process.env.VITE_LILKA_APP_URL,
  mac: process.env.VITE_LILKA_DOWNLOAD_URL,
  windows: process.env.VITE_LILKA_WINDOWS_DOWNLOAD_URL,
  linux: process.env.VITE_LILKA_LINUX_DOWNLOAD_URL,
};

function restoreEnv() {
  for (const [name, value] of Object.entries({
    VITE_LILKA_APP_URL: ORIGINAL_ENV.app,
    VITE_LILKA_DOWNLOAD_URL: ORIGINAL_ENV.mac,
    VITE_LILKA_WINDOWS_DOWNLOAD_URL: ORIGINAL_ENV.windows,
    VITE_LILKA_LINUX_DOWNLOAD_URL: ORIGINAL_ENV.linux,
  })) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

const ROUTES = ['/', '/lilka', '/company', '/privacy', '/retention', '/terms', '/contribute', '/contributors'] as const;

describe('Website routes, SEO parity, and non-landing shells', () => {
  useClientDom();

  afterEach(restoreEnv);

  it('applies declared SEO metadata for every preserved route', async () => {
    const { applyPageSeo, getPageSeo, SITE_ORIGIN, DEFAULT_OG_IMAGE } = await import('@/client/website/seo');

    for (const route of ROUTES) {
      applyPageSeo(route);
      const seo = getPageSeo(route);
      expect(document.title).toBe(seo.title);
      expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(seo.description);
      const expectedCanonical = `${SITE_ORIGIN}${seo.canonicalPath === '/' ? '' : seo.canonicalPath}`;
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(expectedCanonical);
      expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(seo.title);
      expect(document.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(DEFAULT_OG_IMAGE);
      expect(document.documentElement.lang).toBe(seo.lang);
    }
  });

  it('renders CompanyPage with single h1, product link, contact, and footer legal links', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
    const { CompanyPage } = await import('@/client/website/CompanyPage');
    const view = await renderWithProviders(<CompanyPage />);

    expect(view.container.querySelectorAll('h1')).toHaveLength(1);
    expect(view.container.textContent).toContain('Software and AI systems that do the work.');
    expect(view.container.querySelector('a[href="/lilka"]')).not.toBeNull();
    expect(view.container.textContent).toContain('contact@lilka.tech');
    for (const href of ['/privacy', '/retention', '/terms']) {
      expect(view.container.querySelector(`a[href="${href}"]`)).not.toBeNull();
    }
  });

  it('renders legal, contribute, and contributors pages with reduced-aware shell', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
    const [{ LegalPage }, { ContributePage }, { ContributorsPage }] = await Promise.all([
      import('@/client/website/LegalPage'),
      import('@/client/website/ContributePage'),
      import('@/client/website/ContributorsPage'),
    ]);

    const privacy = await renderWithProviders(<LegalPage kind="privacy" />, { reducedMotion: true });
    expect(privacy.container.querySelector('.legal-shell.is-reduced')).not.toBeNull();
    expect(privacy.container.querySelector('h1')?.textContent).toContain('Privacy');
    expect(privacy.container.textContent).toContain('At a glance');
    expect(privacy.container.querySelector('a[href="/retention"]')).not.toBeNull();
    await privacy.unmount();

    const retention = await renderWithProviders(<LegalPage kind="retention" />);
    expect(retention.container.textContent).toContain('Data retention and deletion');
    expect(retention.container.textContent).toContain('30 days');
    await retention.unmount();

    const terms = await renderWithProviders(<LegalPage kind="terms" />);
    expect(terms.container.textContent).toContain('Lilka Terms');
    expect(terms.container.textContent).toContain('Elastic License 2.0');
    await terms.unmount();

    const contribute = await renderWithProviders(<ContributePage />, { reducedMotion: true });
    expect(contribute.container.querySelector('.legal-shell.is-reduced')).not.toBeNull();
    expect(contribute.container.textContent).toContain('Record your acceptance on the PR');
    expect(contribute.container.textContent).toContain('SHA-256:');
    await contribute.unmount();

    const contributors = await renderWithProviders(<ContributorsPage />);
    expect(contributors.container.textContent).toContain('Caleul Raposo Caixeta');
    expect(contributors.container.querySelector('a[href="https://github.com/Caleul"]')).not.toBeNull();
  });
});

describe('LandingPage and App routing, motion, and accessibility', () => {
  useClientDom();

  afterEach(restoreEnv);

  it('renders animated backdrop, animated titles, and micro-interaction hooks when motion is enabled', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
    const [{ LandingPage }, { landingCopy }] = await Promise.all([import('@/client/website/LandingPage'), import('@/client/website/copy/landing.pt')]);

    const view = await renderWithProviders(<LandingPage />, { reducedMotion: false });
    const shell = view.container.querySelector('.site-shell.landing');
    expect(shell?.classList.contains('is-reduced')).toBe(false);

    const backdrop = view.container.querySelector('.landing-backdrop');
    expect(backdrop).not.toBeNull();
    expect(backdrop?.classList.contains('is-animated')).toBe(true);
    expect(backdrop?.getAttribute('aria-hidden')).toBe('true');

    const h1s = [...view.container.querySelectorAll('h1')];
    expect(h1s).toHaveLength(1);
    expect(h1s[0]?.textContent).toContain(landingCopy.hero.title);
    expect(h1s[0]?.classList.contains('anim-text')).toBe(true);
    expect(h1s[0]?.classList.contains('is-animated')).toBe(true);

    expect(view.container.querySelector('header.landing-header')).not.toBeNull();
    expect(view.container.querySelector('main')).not.toBeNull();
    expect(view.container.querySelector('footer.landing-footer')).not.toBeNull();
    expect(view.container.querySelector('.landing-cta-interactive')).not.toBeNull();
    expect(view.container.querySelectorAll('.landing-nav-links a').length).toBeGreaterThanOrEqual(4);

    const footerHrefs = [...view.container.querySelectorAll('footer.landing-footer a')].map((a) => a.getAttribute('href'));
    for (const route of ['/privacy', '/retention', '/terms', '/contribute', '/contributors']) {
      expect(footerHrefs).toContain(route);
    }
  });

  it('switches backdrop, titles, shell hooks, and tour media to static equivalents under prefers-reduced-motion', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
    const { LandingPage } = await import('@/client/website/LandingPage');

    const view = await renderWithProviders(<LandingPage />, { reducedMotion: true });
    expect(view.container.querySelector('.site-shell.landing')?.classList.contains('is-reduced')).toBe(true);
    expect(view.container.querySelector('.landing-backdrop')?.classList.contains('is-animated')).toBe(false);

    const h1 = view.container.querySelector('h1');
    expect(h1?.classList.contains('is-animated')).toBe(false);
    expect(view.container.querySelectorAll('h1')).toHaveLength(1);
    expect(view.container.querySelector('nav[aria-label="Main navigation"]')).not.toBeNull();

    const chapterTitles = [...view.container.querySelectorAll('.chapter-body h2.anim-text')];
    expect(chapterTitles.some((h) => h.classList.contains('is-animated'))).toBe(false);

    const visuals = [...view.container.querySelectorAll('.lk-visual img')];
    expect(visuals).toHaveLength(4);
    for (const img of visuals) {
      expect(img.getAttribute('alt')).toBeTruthy();
    }
    expect(view.container.querySelector('video')).toBeNull();
  });

  it('follows the 9-section flat v1 narrative with real harness-engineer screenshots and official nomenclature', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
    const [{ LandingPage }, { landingCopy, landingSectionOrder }, { landingVisualKeys, landingVisuals }] = await Promise.all([
      import('@/client/website/LandingPage'),
      import('@/client/website/copy/landing.pt'),
      import('@/client/website/landing-media'),
    ]);

    const view = await renderWithProviders(<LandingPage />, { reducedMotion: false });
    const html = view.container.innerHTML;

    expect(landingSectionOrder).toEqual(['produto', 'features', 'transparencia', 'tools', 'lines', 'casos-de-uso', 'fluxos-lines', 'dotagents', 'download']);
    const positions = landingSectionOrder.map((id) => html.indexOf(`id="${id}"`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));

    expect(view.container.textContent).toContain(landingCopy.hero.title);
    expect(view.container.textContent).toContain(landingCopy.features.title);
    expect(view.container.textContent).toContain(landingCopy.transparency.title);
    expect(view.container.textContent).toContain(landingCopy.tools.title);
    expect(view.container.textContent).toContain(landingCopy.lines.title);
    expect(view.container.textContent).toContain(landingCopy.useCases.title);
    expect(view.container.textContent).toContain(landingCopy.workflowExamples.title);
    expect(view.container.textContent).toContain(landingCopy.dotagents.title);
    expect(view.container.textContent).toContain(landingCopy.download.title);
    expect(view.container.textContent).toContain('send_task');
    expect(view.container.textContent).toContain('search_tools');
    expect(view.container.textContent).toContain('call_tool');
    expect(view.container.textContent).toContain('Retorno para ajuste');
    expect(view.container.querySelectorAll('.lk-feature-row')).toHaveLength(5);
    expect(view.container.querySelector('.lk-compare-table')).not.toBeNull();
    expect(view.container.textContent).not.toContain('├──');
    expect(view.container.textContent).not.toContain('└──');
    expect(view.container.textContent).not.toContain('Todos os fluxos');

    const switcherButtons = [...view.container.querySelectorAll('.lk-segmented-btn')];
    expect(switcherButtons).toHaveLength(2);
    expect(view.container.querySelectorAll('.lk-flow-blueprint')).toHaveLength(1);
    expect(view.container.querySelectorAll('.lk-station-detail')).toHaveLength(4);
    expect(view.container.textContent).toContain('Devolve dados para replanejar fix');
    expect(view.container.textContent).not.toContain('SEO & Distribuição');

    await act(async () => {
      (switcherButtons[1] as HTMLButtonElement).click();
    });
    expect(view.container.querySelectorAll('.lk-flow-blueprint')).toHaveLength(1);
    expect(view.container.querySelectorAll('.lk-station-detail')).toHaveLength(4);
    expect(view.container.textContent).toContain('Volta para edição com ajustes pontuais');
    expect(view.container.textContent).toContain('SEO & Distribuição');
    expect(view.container.textContent).not.toContain('Devolve dados para replanejar fix');
    expect(view.container.textContent).toContain('.agents/');
    expect(view.container.textContent).not.toContain('Agências');
    expect(view.container.textContent).not.toContain('Katec');
    expect(view.container.textContent).not.toContain('—');
    expect(view.container.textContent).not.toContain('–');

    // Official Lilka brand mark + wordmark lockup and harness manager explanation
    expect(view.container.querySelector('.lk-brand-icon')).not.toBeNull();
    expect(view.container.querySelector('.lk-brand-wordmark')).not.toBeNull();
    expect(view.container.textContent).toContain('gerenciador');
    expect(view.container.textContent).toContain('harness');

    // Native download modal is present with all 3 desktop platforms
    expect(view.container.querySelector('dialog.lk-modal')).not.toBeNull();
    expect(view.container.querySelectorAll('dialog.lk-modal .lk-modal-option')).toHaveLength(3);

    for (const key of landingVisualKeys) {
      const asset = landingVisuals[key];
      expect(view.container.querySelector(`source[srcset="${asset.webp}"]`)).not.toBeNull();
      expect(view.container.querySelector(`img[src="${asset.png}"]`)).not.toBeNull();
      const webpFile = Bun.file(new URL(`../../../../src/client/website/public${asset.webp}`, import.meta.url));
      const pngFile = Bun.file(new URL(`../../../../src/client/website/public${asset.png}`, import.meta.url));
      expect(await webpFile.exists()).toBe(true);
      expect(await pngFile.exists()).toBe(true);
    }

    expect(view.container.querySelector('.lk-visual--hero img')?.getAttribute('fetchpriority')).toBe('high');
    expect(view.container.querySelectorAll('.lk-visual img[loading="lazy"]')).toHaveLength(3);
  });

  it('routes / and /lilka to the remodeled landing page with configured platform download links', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
    process.env.VITE_LILKA_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.dmg';
    process.env.VITE_LILKA_WINDOWS_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.exe';
    process.env.VITE_LILKA_LINUX_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.AppImage';

    const [{ App }, { landingCopy }] = await Promise.all([import('@/client/website/App'), import('@/client/website/copy/landing.pt')]);
    for (const route of ['/', '/lilka']) {
      const view = await renderWithProviders(<App />, { route });
      expect(view.container.querySelector('h1')?.textContent).toBe(landingCopy.hero.title);
      expect(view.container.querySelector('a[href="https://downloads.lilka.test/lilka.dmg"]')).not.toBeNull();
      expect(view.container.querySelector('a[href="https://downloads.lilka.test/lilka.exe"]')).not.toBeNull();
      expect(view.container.querySelector('a[href="https://downloads.lilka.test/lilka.AppImage"]')).not.toBeNull();
      await view.unmount();
    }

    const companyView = await renderWithProviders(<App />, { route: '/company' });
    expect(companyView.container.textContent).toContain('Software and AI systems that do the work.');
    await companyView.unmount();
  });
});
