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
          onstart({ startup }) {
            void startup([path.resolve(__dirname, 'dist-electron/main.js'), '--no-sandbox']);
          },
        },
        preload: {
          input: path.resolve(__dirname, 'electron/preload.ts'),
        },
      }),
  ].filter(Boolean),
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '../../../src'),
      '@brand': path.resolve(__dirname, '../../../src/assets/brand'),
      '@client': path.resolve(__dirname, '../../../src/client'),
      '@server': path.resolve(__dirname, '../../../src/server'),
      '@shared': path.resolve(__dirname, '../../../src/server/shared'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/trpc': {
        target: 'http://127.0.0.1:3000',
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
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/api/workspace-asset': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/api/trpc': {
        target: 'http://127.0.0.1:3001',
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
          if (id.includes('pdfjs-dist')) return 'viewer-pdf';
          if (id.includes('/xlsx/') || id.includes('node_modules/xlsx')) return 'viewer-spreadsheet';
          if (id.includes('docx-preview') || id.includes('pptx-preview')) return 'viewer-office';
          if (id.includes('@tiptap') || id.includes('prosemirror')) return 'viewer-richtext';
        },
      },
    },
  },
});

export default config;
