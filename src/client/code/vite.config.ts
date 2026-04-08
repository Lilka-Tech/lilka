import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/client/code',
  plugins: [react({})],
  resolve: {
    alias: {
      '@/': path.resolve(__dirname, '../../../src/') + '/',
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/trpc': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: '../../../dist-code',
    emptyOutDir: true,
  },
});
