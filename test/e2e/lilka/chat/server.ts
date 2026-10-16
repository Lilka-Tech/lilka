/**
 * Starts the chat E2E test infrastructure:
 * 1. NestJS server with MockAiAdapter on a random port
 * 2. Vite dev server on port 5174 proxying /trpc to the NestJS server
 */

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { isolateServerRuntime } from '../isolated-server-runtime';
import { exitWhenOrphaned } from '../playwright-orphan-guard';

async function main() {
  const runtime = isolateServerRuntime();
  exitWhenOrphaned();
  const { createChatE2EServer } = await import('./setup');
  const { baseUrl } = await createChatE2EServer();
  console.log(`[chat-e2e] NestJS server running at ${baseUrl}`);

  // Write server URL so tests can use it for fixture registration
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
      port: 5174,
      strictPort: true,
      proxy: {
        '/trpc': { target: baseUrl, changeOrigin: true },
      },
    },
    optimizeDeps: { exclude: ['monaco-editor'] },
  });

  await vite.listen();
  console.log(`[chat-e2e] Vite dev server running at http://localhost:5174`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
