import path from 'path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/client/cowork',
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
  build: {
    outDir: '../../../dist',
    emptyOutDir: true,
  },
});
