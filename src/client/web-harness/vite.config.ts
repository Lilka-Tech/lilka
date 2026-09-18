import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Web harness Vite target (WHARN-01). Mirrors src/client/website: a standalone
// browser bundle, distinct from the Electron renderer. It mounts the reused
// harness React subtree under AuthProvider + TRPCProvider (see main.tsx),
// pointing the tRPC client at the Cloud API via VITE_API_URL at runtime.
export default defineConfig({
  root: 'src/client/web-harness',
  plugins: [react({})],
  server: {
    port: 5175,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '../../../src'),
      '@brand': path.resolve(__dirname, '../../../src/assets/brand'),
    },
  },
  build: {
    outDir: '../../../dist/web-harness',
    emptyOutDir: true,
  },
});
