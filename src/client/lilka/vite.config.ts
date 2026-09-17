import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import electron from 'vite-plugin-electron/simple';

// Overridable so an isolated Lilka instance (e.g. website product-tour recordings)
// can run next to the regular dev server without touching the developer's data.
const lilkaServer = `http://127.0.0.1:${process.env.LILKA_SERVER_PORT ?? '3000'}`;
const devServerPort = Number(process.env.LILKA_VITE_PORT ?? 5173);

const config = defineConfig({
  root: 'src/client/lilka',
  plugins: [
    react({}),
    process.env.ELECTRON === 'true' &&
      electron({
        main: {
          entry: path.resolve(__dirname, 'electron/main.ts'),
          vite: {
            build: {
              sourcemap: process.env.LILKA_DESKTOP_DIAGNOSTIC_BUILD === 'true',
              minify: true,
              rollupOptions: { external: ['electron'] },
            },
          },
          onstart({ startup }) {
            void startup([path.resolve(__dirname, 'dist-electron/main.js'), '--no-sandbox']);
          },
        },
        preload: [
          {
            input: path.resolve(__dirname, 'electron/preload.ts'),
            vite: {
              build: {
                sourcemap: process.env.LILKA_DESKTOP_DIAGNOSTIC_BUILD === 'true',
                minify: true,
                rollupOptions: { external: ['electron'] },
              },
            },
          },
          {
            input: path.resolve(__dirname, 'electron/overlay-preload.ts'),
            vite: {
              build: {
                sourcemap: process.env.LILKA_DESKTOP_DIAGNOSTIC_BUILD === 'true',
                minify: true,
                rollupOptions: { external: ['electron'] },
              },
            },
          },
        ],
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
    port: devServerPort,
    proxy: {
      '/trpc': {
        target: lilkaServer,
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
        target: lilkaServer,
        changeOrigin: true,
      },
      '/api/chat-attachments': { target: lilkaServer, changeOrigin: true },
      '/api/audio-prompts': {
        target: lilkaServer,
        changeOrigin: true,
      },
      '/api/workspace-asset': {
        target: lilkaServer,
        changeOrigin: true,
      },
      '/api/trpc': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      '/v1': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
      '/webhook/stripe-marketplace': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
  optimizeDeps: {
    exclude: ['monaco-editor'],
  },
  build: {
    outDir: '../../../dist',
    emptyOutDir: true,
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/') ||
            id.includes('/node_modules/react-router')
          )
            return 'vendor-react';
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
