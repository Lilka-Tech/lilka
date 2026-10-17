import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const temporaryProfile = mkdtempSync(path.join(tmpdir(), 'lilka-terminal-smoke-'));
const outputDirectory = path.resolve('output/playwright/terminal-lifecycle-electron');
mkdirSync(outputDirectory, { recursive: true });
const root = process.cwd();
const vite = await createServer({
  configFile: false,
  root: path.join(root, 'test/scripts/fixtures/terminal-lifecycle-electron'),
  plugins: [(await import('@vitejs/plugin-react')).default()],
  resolve: {
    alias: [
      { find: '@/client/lilka/contexts/ThemeContext', replacement: path.join(root, 'test/scripts/fixtures/terminal-lifecycle-electron/theme.ts') },
      { find: '@/client/lilka/service', replacement: path.join(root, 'test/scripts/fixtures/terminal-lifecycle-electron/service.ts') },
      { find: '@', replacement: path.join(root, 'src') },
    ],
  },
  server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false },
  optimizeDeps: { include: ['react', 'react-dom/client', '@xterm/xterm', '@xterm/addon-fit'] },
});
await vite.listen();
const env = {
  ...process.env,
  TERMINAL_QA_URL: `http://127.0.0.1:${(vite.httpServer!.address() as { port: number }).port}`,
  TERMINAL_QA_USER_DATA: temporaryProfile,
  TERMINAL_QA_OUTPUT: path.join(outputDirectory, 'proof.json'),
};
delete env.ELECTRON_RUN_AS_NODE;
const processQa = Bun.spawn(
  [path.join(root, 'node_modules/.bin/electron'), path.join(root, 'test/scripts/fixtures/terminal-lifecycle-electron/electron-main.cjs')],
  { env, stdout: 'inherit', stderr: 'inherit' },
);
const code = await processQa.exited;
await vite.close();
rmSync(temporaryProfile, { recursive: true, force: true });
process.exit(code);
