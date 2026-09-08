export const HISTORY_MAC_BROWSER_APP_IDS = ['com.google.Chrome', 'org.chromium.Chromium', 'com.apple.Safari', 'company.thebrowser.dia'] as const;

/** Implementation inventory only: never authorizes capture or proves permission. */
export type HistoryCaptureCapabilities = {
  platform: string;
  linuxSession?: 'x11' | 'wayland' | 'unknown';
  waylandPortalSession?: 'not-implemented';
  screenshotAdapter: 'electron' | 'not-implemented';
  accessibilityAdapter: 'mac-ax' | 'windows-uia' | 'linux-atspi' | 'not-implemented';
  activeWindowIdentity: 'mac-native' | 'windows-native' | 'linux-x11' | 'not-implemented';
  documentPathAdapter: 'mac-ax-document' | 'not-implemented';
  browserOriginApps: readonly string[];
};

export function historyCaptureCapabilities(platform: string, sessionType?: string): HistoryCaptureCapabilities {
  const x11 = platform === 'linux' && sessionType === 'x11';
  return {
    platform,
    ...(platform === 'linux'
      ? {
          linuxSession: sessionType === 'x11' || sessionType === 'wayland' ? sessionType : ('unknown' as const),
          waylandPortalSession: 'not-implemented' as const,
        }
      : {}),
    screenshotAdapter: ['darwin', 'win32', 'linux'].includes(platform) ? 'electron' : 'not-implemented',
    accessibilityAdapter: platform === 'darwin' ? 'mac-ax' : platform === 'win32' ? 'windows-uia' : x11 ? 'linux-atspi' : 'not-implemented',
    activeWindowIdentity: platform === 'darwin' ? 'mac-native' : platform === 'win32' ? 'windows-native' : x11 ? 'linux-x11' : 'not-implemented',
    documentPathAdapter: platform === 'darwin' ? 'mac-ax-document' : 'not-implemented',
    browserOriginApps: platform === 'darwin' ? [...HISTORY_MAC_BROWSER_APP_IDS] : [],
  };
}
