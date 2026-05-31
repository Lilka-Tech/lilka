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
    });
  });

  it('rejects missing or invalid app URLs', () => {
    expect(() => getWebsiteConfig({})).toThrow();
    expect(() =>
      getWebsiteConfig({
        VITE_LILKA_APP_URL: 'localhost:5173',
      }),
    ).toThrow();
  });
});
