import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { isolateServerRuntime } from '../isolated-server-runtime';
import { exitWhenOrphaned } from '../playwright-orphan-guard';

async function main() {
  const runtime = isolateServerRuntime();
  exitWhenOrphaned();
  const { createAgencyE2EServer } = await import('./setup');
  const { baseUrl } = await createAgencyE2EServer({ databasePath: path.join(process.env.LILKA_DATA_DIR!, 'agency-e2e.sqlite') });
  console.log(`[agency-e2e] NestJS server running at ${baseUrl}`);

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
      port: 5175,
      strictPort: true,
      proxy: {
        '/trpc': { target: baseUrl, changeOrigin: true, ws: true },
      },
    },
    optimizeDeps: { exclude: ['monaco-editor'] },
  });

  await vite.listen();
  console.log(`[agency-e2e] Vite dev server running at http://localhost:5175`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
