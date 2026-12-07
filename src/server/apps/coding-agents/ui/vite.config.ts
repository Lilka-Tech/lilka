import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      '/v1': 'http://127.0.0.1:3003',
      '/trpc': 'http://127.0.0.1:3003',
    },
  },
  build: { outDir: 'dist', sourcemap: false },
});
