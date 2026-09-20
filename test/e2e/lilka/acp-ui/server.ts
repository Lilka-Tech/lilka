import path from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { isolateServerRuntime } from '../isolated-server-runtime';

const ROOT = path.resolve(import.meta.dir);
const REPO = path.resolve(import.meta.dir, '../../../..');
const PORT = 5178;

async function main() {
  const runtime = isolateServerRuntime();
  const vite = await createServer({
    root: ROOT,
    configFile: false,
    cacheDir: runtime.cacheDir,
    plugins: [react()],
    resolve: {
      alias: [
        // Stub the trpc service so the real ACP components render with controlled data.
        { find: /^@\/client\/lilka\/service$/, replacement: path.join(ROOT, 'service-stub.ts') },
        { find: '@brand', replacement: path.join(REPO, 'src/assets/brand') },
        { find: '@', replacement: path.join(REPO, 'src') },
      ],
    },
    server: { port: PORT, strictPort: true },
    optimizeDeps: { exclude: ['monaco-editor'] },
    logLevel: 'error',
  });
  await vite.listen();
  console.log(`[acp-ui-harness] Vite running at http://localhost:${PORT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
