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
        timeout: 0,
        proxyTimeout: 0,
        configure: (proxy) => {
          proxy.on('proxyRes', (proxyRes) => {
            if (proxyRes.headers['content-type']?.includes('text/event-stream')) {
              proxyRes.headers['cache-control'] = 'no-cache';
              proxyRes.headers['x-accel-buffering'] = 'no';
            }
          });
        },
      },
      '/api/recordings': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/api/trpc': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  optimizeDeps: {
    exclude: ['monaco-editor'],
  },
  build: {
    outDir: '../../../dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('monaco-editor')) return 'monaco-editor';
        },
      },
    },
  },
});

export default config;
