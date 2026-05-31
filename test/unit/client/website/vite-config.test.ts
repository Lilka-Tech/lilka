import { afterEach, describe, expect, it } from 'bun:test';
import type { ConfigEnv, UserConfig } from 'vite';
import websiteViteConfig from '@/client/website/vite.config';

const ORIGINAL_APP_URL = process.env.VITE_LILKA_APP_URL;

async function resolveWebsiteViteConfig(command: ConfigEnv['command']): Promise<UserConfig> {
  if (typeof websiteViteConfig === 'function') {
    return (await websiteViteConfig({ command, mode: 'test' })) as UserConfig;
  }
  return websiteViteConfig as UserConfig;
}

describe('website Vite config', () => {
  afterEach(() => {
    if (ORIGINAL_APP_URL === undefined) delete process.env.VITE_LILKA_APP_URL;
    else process.env.VITE_LILKA_APP_URL = ORIGINAL_APP_URL;
  });

  it('uses the default fallback URL when VITE_LILKA_APP_URL is not set', async () => {
    delete process.env.VITE_LILKA_APP_URL;

    const config = await resolveWebsiteViteConfig('serve');

    expect(config.root).toBe('src/client/website');
    expect(String(process.env.VITE_LILKA_APP_URL)).toBe('http://localhost:5173');
  });

  it('uses the default fallback URL for builds when not configured', async () => {
    delete process.env.VITE_LILKA_APP_URL;

    const config = await resolveWebsiteViteConfig('build');

    expect(config.root).toBe('src/client/website');
    expect(String(process.env.VITE_LILKA_APP_URL)).toBe('http://localhost:5173');
  });

  it('fails when the Lilka app URL is invalid', async () => {
    process.env.VITE_LILKA_APP_URL = 'localhost:5173';

    await expect(resolveWebsiteViteConfig('build')).rejects.toThrow('VITE_LILKA_APP_URL must be an absolute HTTP(S) URL');
  });

  it('preserves a configured Lilka app URL', async () => {
    process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test';

    const config = await resolveWebsiteViteConfig('build');

    expect(config.root).toBe('src/client/website');
    expect(String(process.env.VITE_LILKA_APP_URL)).toBe('https://app.lilka.test');
  });
});
