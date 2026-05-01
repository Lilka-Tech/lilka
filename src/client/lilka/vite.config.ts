import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import electron from 'vite-plugin-electron/simple';

const config = defineConfig({
  root: 'src/client/lilka',
  plugins: [
    react({}),
    process.env.ELECTRON === 'true' &&
      electron({
        main: {
          entry: path.resolve(__dirname, 'electron/main.ts'),
        },
        preload: {
          input: path.resolve(__dirname, 'electron/preload.ts'),
        },
      }),
  ].filter(Boolean),
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '../../../src'),
      '@client': path.resolve(__dirname, '../../../src/client'),
      '@server': path.resolve(__dirname, '../../../src/server'),
      '@shared': path.resolve(__dirname, '../../../src/server/shared'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/trpc': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  optimizeDeps: {
    include: [
      'monaco-editor',
      'monaco-editor/esm/vs/language/json/jsonMode',
      'monaco-editor/esm/vs/language/typescript/tsMode',
      'monaco-editor/esm/vs/basic-languages/typescript/typescript',
      'monaco-editor/esm/vs/basic-languages/javascript/javascript',
    ],
  },
  build: {
    outDir: '../../../dist',
    emptyOutDir: true,
  },
});

export default config;
