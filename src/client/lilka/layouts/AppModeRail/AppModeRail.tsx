import { ElectronTitlebarContainer } from '@/client/lilka/layouts/ElectronTitlebar/ElectronTitlebar';

export { appModeFromPathSegment, appModePath } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';

/**
 * The unified top bar. Lilka runs as a single Electron-style chrome (no separate
 * web layout); this always renders the titlebar container.
 */
export function AppModeRail() {
  return <ElectronTitlebarContainer />;
}
