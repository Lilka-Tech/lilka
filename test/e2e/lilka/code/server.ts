import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { isolateServerRuntime } from '../isolated-server-runtime';
import { exitWhenOrphaned } from '../playwright-orphan-guard';

async function main() {
  const runtime = isolateServerRuntime();
  exitWhenOrphaned();
  const { createCodeE2EServer } = await import('./setup');
  const { baseUrl } = await createCodeE2EServer();
  console.log(`[code-e2e] NestJS server running at ${baseUrl}`);

  writeFileSync(path.resolve(__dirname, '.server-url'), baseUrl);

  const vite = await createServer({
    appType: 'spa',
    root: path.resolve(__dirname, '../../../../src/client/lilka'),
    configFile: false,
    cacheDir: runtime.cacheDir,
    plugins: [(await import('@vitejs/plugin-react')).default()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '../../../../src'),
        '@brand': path.resolve(__dirname, '../../../../src/assets/brand'),
        '@client': path.resolve(__dirname, '../../../../src/client'),
        '@server': path.resolve(__dirname, '../../../../src/server'),
        '@shared': path.resolve(__dirname, '../../../../src/server/shared'),
      },
    },
    server: {
      port: 5176,
      strictPort: true,
      proxy: {
        '/trpc': { target: baseUrl, changeOrigin: true, ws: true },
        '/api/trpc': {
          target: process.env.LILKA_API_URL ?? 'http://127.0.0.1:3001',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
    optimizeDeps: { exclude: ['monaco-editor'] },
  });

  await vite.listen();
  console.log(`[code-e2e] Vite dev server running at http://localhost:5176`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
