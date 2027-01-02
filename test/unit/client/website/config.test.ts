import { describe, expect, it } from 'bun:test';
import { getWebsiteConfig } from '@/client/website/config';

describe('website config', () => {
  it('reads the Lilka app URL from Vite env', () => {
    expect(
      getWebsiteConfig({
        VITE_LILKA_APP_URL: 'https://app.lilka.test',
      }),
    ).toEqual({
      lilkaAppUrl: 'https://app.lilka.test',
      lilkaApiUrl: 'http://127.0.0.1:3001',
      lilkaDownloadUrl: 'https://github.com/Lilka-Tech/lilka/releases/latest/download/Lilka-mac-arm64.dmg',
      lilkaWindowsDownloadUrl: 'https://github.com/Lilka-Tech/lilka/releases/latest/download/Lilka-win-x64.exe',
      lilkaLinuxDownloadUrl: 'https://github.com/Lilka-Tech/lilka/releases/latest/download/Lilka-linux-x86_64.AppImage',
    });
  });

  it('allows deployment-specific API and download URL overrides', () => {
    expect(
      getWebsiteConfig({
        VITE_LILKA_APP_URL: 'https://app.lilka.test',
        VITE_LILKA_API_URL: 'https://api.lilka.test/',
        VITE_LILKA_DOWNLOAD_URL: 'https://downloads.lilka.test/mac.dmg',
        VITE_LILKA_WINDOWS_DOWNLOAD_URL: 'https://downloads.lilka.test/windows.exe',
        VITE_LILKA_LINUX_DOWNLOAD_URL: 'https://downloads.lilka.test/linux.AppImage',
      }),
    ).toMatchObject({
      lilkaApiUrl: 'https://api.lilka.test',
      lilkaDownloadUrl: 'https://downloads.lilka.test/mac.dmg',
      lilkaWindowsDownloadUrl: 'https://downloads.lilka.test/windows.exe',
      lilkaLinuxDownloadUrl: 'https://downloads.lilka.test/linux.AppImage',
    });
  });

  it('rejects missing or invalid app and API URLs', () => {
    expect(() => getWebsiteConfig({})).toThrow();
    expect(() =>
      getWebsiteConfig({
        VITE_LILKA_APP_URL: 'localhost:5173',
      }),
    ).toThrow();
    expect(() =>
      getWebsiteConfig({
        VITE_LILKA_APP_URL: 'https://app.lilka.test',
        VITE_LILKA_API_URL: 'localhost:3001',
      }),
    ).toThrow();
  });
});
