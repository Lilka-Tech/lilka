import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { isolateServerRuntime } from '../isolated-server-runtime';
import { exitWhenOrphaned } from '../playwright-orphan-guard';

async function main() {
  const runtime = isolateServerRuntime();
  exitWhenOrphaned();
  const { createChatE2EServer } = await import('../chat/setup');
  const { baseUrl } = await createChatE2EServer({ realProvider: process.env.LILKA_HOOK_REAL_PROVIDER === '1' });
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
    server: { port: 5177, strictPort: true, proxy: { '/trpc': { target: baseUrl, changeOrigin: true } } },
    optimizeDeps: { exclude: ['monaco-editor'] },
  });
  await vite.listen();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
