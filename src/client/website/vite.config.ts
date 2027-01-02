import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const DEFAULT_DEV_LILKA_APP_URL = 'http://localhost:5173';
const DEFAULT_DEV_LILKA_API_URL = 'http://127.0.0.1:3001';

function assertHttpUrl(value: string, envName: string) {
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') return value;
  } catch {}

  throw new Error(`${envName} must be an absolute HTTP(S) URL.`);
}

function resolveOptionalHttpUrl(mode: string, envName: string, fallback: string) {
  const viteEnv = loadEnv(mode, process.cwd(), 'VITE_');
  const configured = process.env[envName] || viteEnv[envName];

  if (configured) return assertHttpUrl(configured, envName);
  return fallback;
}

export default defineConfig(({ mode }) => {
  process.env.VITE_LILKA_APP_URL = resolveOptionalHttpUrl(mode, 'VITE_LILKA_APP_URL', DEFAULT_DEV_LILKA_APP_URL);
  process.env.VITE_LILKA_API_URL = resolveOptionalHttpUrl(mode, 'VITE_LILKA_API_URL', DEFAULT_DEV_LILKA_API_URL);

  return {
    root: 'src/client/website',
    plugins: [react({})],
    server: {
      port: Number(process.env.LILKA_WEBSITE_PORT ?? 5179),
      strictPort: true,
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '../../../src'),
        '@brand': path.resolve(__dirname, '../../../src/assets/brand'),
      },
    },
    build: {
      outDir: '../../../dist/website',
      emptyOutDir: true,
    },
  };
});
