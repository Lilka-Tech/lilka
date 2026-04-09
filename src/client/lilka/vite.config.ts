import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/client/lilka',
  plugins: [react({})],
  resolve: {
    alias: {
      '@/': path.resolve(__dirname, '../../../src/') + '/',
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
    include: ['monaco-editor'],
  },
  build: {
    outDir: '../../../dist',
    emptyOutDir: true,
  },
});
