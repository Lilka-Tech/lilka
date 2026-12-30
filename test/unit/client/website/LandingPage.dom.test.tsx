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

describe('Website routes, bilingual copy, accessibility, and guardrails', () => {
  useClientDom();

  afterEach(restoreEnv);

  it('renders EN root and /pt landing routes with 7 progressive sections, accessible tabs, and zero forbidden copy', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
    process.env.VITE_LILKA_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.dmg';
    process.env.VITE_LILKA_WINDOWS_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.exe';
    process.env.VITE_LILKA_LINUX_DOWNLOAD_URL = 'https://downloads.lilka.test/lilka.AppImage';

    const [{ App }, { getSiteCopy }] = await Promise.all([import('@/client/website/App'), import('@/client/website/copy')]);

    for (const [route, locale] of [
      ['/', 'en'],
      ['/pt', 'pt-BR'],
      ['/lilka', 'en'],
      ['/pt/lilka', 'pt-BR'],
    ] as const) {
      const copy = getSiteCopy(locale);
      const view = await renderWithProviders(<App />, { route, reducedMotion: false });
      const html = view.container.innerHTML;
      const text = view.container.textContent ?? '';

      expect(view.container.querySelectorAll('h1')).toHaveLength(1);
      expect(view.container.querySelector('h1')?.textContent).toBe(copy.landing.hero.title);
      expect(view.container.querySelector('header.landing-header')).not.toBeNull();
      expect(view.container.querySelector('footer.landing-footer')).not.toBeNull();
      expect(view.container.querySelector('.lk-lang-switch a[href="/"]')).not.toBeNull();
      expect(view.container.querySelector('.lk-lang-switch a[href="/pt"]')).not.toBeNull();

      const sectionIds = ['hero', 'process', 'lines', 'harness', 'workspace', 'research', 'download'];
      const positions = sectionIds.map((id) => html.indexOf(`id="${id}"`));
      expect(positions.every((pos) => pos >= 0)).toBe(true);
      expect(positions).toEqual([...positions].sort((a, b) => a - b));

      // Guardrails: zero outdated/banned copy
      expect(text).not.toContain('call_tool');
      expect(text).not.toContain('v1.0');
      expect(text).not.toContain('Agências');
      expect(text).not.toContain('Agência');
      expect(text).not.toContain('Katec');
      expect(text).not.toContain('—');
      expect(text).not.toContain('–');
      expect(text).not.toContain('├──');
      expect(text).not.toContain('└──');
      expect(text).toContain('Developer Preview');
      expect(text).toContain('v0.2.0');
      expect(text).toContain('execute_tools');

      // Download links & native modal
      expect(view.container.querySelector('a[href="https://downloads.lilka.test/lilka.dmg"]')).not.toBeNull();
      expect(view.container.querySelector('a[href="https://downloads.lilka.test/lilka.exe"]')).not.toBeNull();
      expect(view.container.querySelector('a[href="https://downloads.lilka.test/lilka.AppImage"]')).not.toBeNull();
      expect(view.container.querySelectorAll('dialog.lk-modal .lk-modal-option')).toHaveLength(3);

      // Accessible tablists: 2 Line flows + 4 Beyond the Core tabs
      const lineTabs = [...view.container.querySelectorAll('#lines [role="tab"]')] as HTMLButtonElement[];
      expect(lineTabs).toHaveLength(2);
      expect(lineTabs[0]?.getAttribute('aria-selected')).toBe('true');
      await act(async () => {
        lineTabs[1]?.click();
      });
      expect(lineTabs[1]?.getAttribute('aria-selected')).toBe('true');

      const beyondTabs = [...view.container.querySelectorAll('#workspace [role="tab"]')] as HTMLButtonElement[];
      expect(beyondTabs).toHaveLength(4);
      expect(beyondTabs[0]?.getAttribute('aria-selected')).toBe('true');
      await act(async () => {
        beyondTabs[0]?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      });
      expect(beyondTabs[1]?.getAttribute('aria-selected')).toBe('true');
      await act(async () => {
        beyondTabs[3]?.click();
      });
      expect(beyondTabs[3]?.getAttribute('aria-selected')).toBe('true');
      expect(view.container.querySelector('#workspace')?.textContent).toContain('Transcribe');
      expect(view.container.querySelector('#workspace')?.textContent).toContain('Handoff');

      // Image priority rules: only Hero LCP uses fetchpriority="high"
      expect(view.container.querySelectorAll('img[fetchpriority="high"]')).toHaveLength(1);
      expect(view.container.querySelector('.lk-visual--hero img')?.getAttribute('fetchpriority')).toBe('high');
      expect(view.container.querySelector('.lk-visual--hero img')?.getAttribute('loading')).toBeNull();
      expect(view.container.querySelectorAll('video')).toHaveLength(0);

      await view.unmount();
    }
  });

  it('respects prefers-reduced-motion across landing and secondary pages', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
    const { LandingPage } = await import('@/client/website/LandingPage');
    const view = await renderWithProviders(<LandingPage locale="en" />, { reducedMotion: true });
    expect(view.container.querySelector('.site-shell.landing')?.classList.contains('is-reduced')).toBe(true);
    expect(view.container.querySelector('.landing-backdrop')?.classList.contains('is-animated')).toBe(false);
    expect(view.container.querySelector('h1')?.classList.contains('is-animated')).toBe(false);
    await view.unmount();
  });

  it('renders bilingual company, security, and contributors plus EN-only legal pages on the unified flat shell', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
    const { App } = await import('@/client/website/App');

    const companyEn = await renderWithProviders(<App />, { route: '/company' });
    expect(companyEn.container.textContent).toContain('Software built so AI work stays inspectable.');
    expect(companyEn.container.querySelector('img.brand-wordmark')).toBeNull();
    await companyEn.unmount();

    const companyPt = await renderWithProviders(<App />, { route: '/pt/company' });
    expect(companyPt.container.textContent).toContain('Software feito para o trabalho com IA continuar inspecionável.');
    await companyPt.unmount();

    const securityPt = await renderWithProviders(<App />, { route: '/pt/security' });
    expect(securityPt.container.textContent).toContain('Sem intermediário oculto.');
    expect(securityPt.container.textContent).toContain('execute_tools');
    await securityPt.unmount();

    const contributorsPt = await renderWithProviders(<App />, { route: '/pt/contributors' });
    expect(contributorsPt.container.textContent).toContain('Caleul Raposo Caixeta');
    await contributorsPt.unmount();

    const privacy = await renderWithProviders(<App />, { route: '/pt/privacy' });
    expect(privacy.container.textContent).toContain('Privacy at Lilka');
    expect(privacy.container.textContent).toContain('apenas em inglês');
    await privacy.unmount();

    const contribute = await renderWithProviders(<App />, { route: '/contribute' });
    expect(contribute.container.textContent).toContain('Record your acceptance on the PR');
    expect(contribute.container.textContent).toContain('SHA-256:');
    await contribute.unmount();

    const terms = await renderWithProviders(<App />, { route: '/terms' });
    expect(terms.container.textContent).toContain('Elastic License 2.0');
    expect(terms.container.textContent).toContain('product screenshots are captured');
    await terms.unmount();
  });
});
