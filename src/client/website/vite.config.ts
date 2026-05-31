import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const DEFAULT_DEV_LILKA_APP_URL = 'http://localhost:5173';

function assertHttpUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') return value;
  } catch {}

  throw new Error('VITE_LILKA_APP_URL must be an absolute HTTP(S) URL.');
}

function resolveLilkaAppUrl(command: 'build' | 'serve', mode: string) {
  const viteEnv = loadEnv(mode, process.cwd(), 'VITE_');
  const configuredAppUrl = process.env.VITE_LILKA_APP_URL || viteEnv.VITE_LILKA_APP_URL;

  if (configuredAppUrl) return assertHttpUrl(configuredAppUrl);
  if (command === 'serve') return DEFAULT_DEV_LILKA_APP_URL;

  throw new Error('VITE_LILKA_APP_URL must be configured before building the website app.');
}

export default defineConfig(({ command, mode }) => {
  process.env.VITE_LILKA_APP_URL = resolveLilkaAppUrl(command, mode);

  return {
    root: 'src/client/website',
    plugins: [react({})],
    server: {
      port: 5174,
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '../../../src'),
      },
    },
    build: {
      outDir: '../../../dist/website',
      emptyOutDir: true,
    },
  };
});
