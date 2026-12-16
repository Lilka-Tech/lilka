import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { createThemeDraft, mapThemeManifests, themeDraftToArtifact } from '@/client/lilka/features/console/views/AppearanceView/appearanceView.mappers';

const local: any = {
  ...themeDraftToArtifact({ ...createThemeDraft(), name: 'My theme' }),
  id: 'theme-1',
  isActive: false,
  backgroundConfig: null,
  editorConfig: null,
  uiConfig: null,
};
let saves = 0;
let failSave = false;
let published: any = null;
mock.module('@/client/lilka/features/console/views/AppearanceView/useAppearanceThemes', () => ({
  useAppearanceThemes: () => ({
    clearError: () => {},
    activeThemeId: null,
    availableThemes: mapThemeManifests([local]),
    busy: false,
    isLoading: false,
    localThemes: [local],
    removeTheme: () => {},
    selectTheme: () => {},
    saveTheme: async (draft: any) => {
      saves++;
      return failSave ? null : { ...local, ...themeDraftToArtifact(draft), id: local.id };
    },
  }),
}));
mock.module('@/client/lilka/features/console/views/AppearanceView/useAppearanceIcons', () => ({ useAppearanceIcons: () => ({}) }));
mock.module('@/client/lilka/features/console/views/MarketView/MarketplacePublishDialog', () => ({
  MarketplacePublishDialog: ({ initialTheme, onClose }: any) => {
    published = initialTheme;
    return (
      <button type="button" onClick={onClose}>
        Fechar publicação
      </button>
    );
  },
}));
it('opens creation from theme list and saves edited theme before publication without publishing on save failure', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    HTMLInputElement: browser.HTMLInputElement,
    Event: browser.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ThemeManager } = await import('@/client/lilka/features/console/views/AppearanceView/AppearanceView');
  const container = document.createElement('div');
  const root = createRoot(container);
  const click = async (label: string) => {
    const b = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
    expect(b).toBeDefined();
    await act(async () => b!.click());
  };
  try {
    await act(async () => root.render(<ThemeManager />));
    expect(container.textContent).not.toContain('Visual editor');
    expect(container.querySelector('input[placeholder="One Dark Modern"]')).toBeNull();
    await click('Create theme');
    expect(container.querySelector('input[placeholder="One Dark Modern"]')).not.toBeNull();
    await click('Close editor');
    await click('Edit');
    const field = container.querySelector<HTMLInputElement>('input[placeholder="One Dark Modern"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Edited theme');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('Publish to Marketplace');
    expect(saves).toBe(1);
    expect(published).toMatchObject({ id: 'theme-1', name: 'Edited theme', semver: '1.0.0' });
    await click('Fechar publicação');
    published = null;
    failSave = true;
    await click('Publish to Marketplace');
    expect(saves).toBe(2);
    expect(published).toBeNull();

    let currentUrl = '';
    function LocationProbe() {
      const loc = useLocation();
      currentUrl = `${loc.pathname}${loc.search}`;
      return null;
    }
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/projects?view=settings&section=appearance']}>
          <ThemeManager />
          <LocationProbe />
        </MemoryRouter>,
      ),
    );
    await click('Add');
    expect(currentUrl).toBe('/projects?view=marketplace&category=theme');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
