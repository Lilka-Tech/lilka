import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { UserConfig } from 'vite';

/**
 * Smoke tests for Vite + Electron configuration.
 *
 * Validates:
 * - Requirement 3.4: Vite dev server proxy for /trpc is preserved with Electron
 * - Requirement 8.4: Web mode compatibility is maintained (config loads without ELECTRON set)
 */

// Mock vite-plugin-electron/simple so the top-level import in vite.config.ts
// doesn't fail in the test environment (the actual package expects Electron internals).
const mockElectronPlugin = mock((_opts: unknown) => ({
  name: 'vite-plugin-electron',
}));

mock.module('vite-plugin-electron/simple', () => ({
  default: mockElectronPlugin,
}));

// Helper: dynamically import vite.config.ts and return the resolved config.
// Clears the require cache each time so env var changes take effect.
async function loadViteConfig(): Promise<UserConfig> {
  // Bust the module cache so the config re-evaluates process.env
  for (const key of Object.keys(require.cache)) {
    if (key.includes('lilka/vite.config')) {
      delete require.cache[key];
    }
  }

  const mod = await import('@/client/lilka/vite.config.js');
  const exported = mod.default as UserConfig | ((env: { mode: string; command: string }) => UserConfig);
  return typeof exported === 'function' ? exported({ mode: 'development', command: 'serve' }) : exported;
}

describe('Vite + Electron configuration smoke tests', () => {
  beforeEach(() => {
    mockElectronPlugin.mockClear();
  });

  describe('Web mode (ELECTRON unset)', () => {
    it('imports vite.config.ts without errors when ELECTRON is not set', async () => {
      delete process.env.ELECTRON;

      const config = await loadViteConfig();
      expect(config).toBeDefined();
      expect(typeof config).toBe('object');
    });

    it('does not activate the electron plugin when ELECTRON is not set', async () => {
      delete process.env.ELECTRON;

      await loadViteConfig();
      expect(mockElectronPlugin).not.toHaveBeenCalled();
    });
  });

  describe('Proxy configuration', () => {
    it('has a proxy entry for /trpc targeting loopback port 3000', async () => {
      delete process.env.ELECTRON;

      const config = await loadViteConfig();

      const proxy = config.server?.proxy;
      expect(proxy).toBeDefined();
      expect(proxy).toHaveProperty('/trpc');

      const trpcProxy = (proxy as Record<string, unknown>)['/trpc'] as Record<string, unknown>;
      expect(trpcProxy.target).toBe('http://127.0.0.1:3000');
    });

    it('preserves the /trpc proxy when ELECTRON is set', async () => {
      process.env.ELECTRON = 'true';

      try {
        const config = await loadViteConfig();

        const proxy = config.server?.proxy;
        expect(proxy).toBeDefined();
        expect(proxy).toHaveProperty('/trpc');

        const trpcProxy = (proxy as Record<string, unknown>)['/trpc'] as Record<string, unknown>;
        expect(trpcProxy.target).toBe('http://127.0.0.1:3000');
      } finally {
        delete process.env.ELECTRON;
      }
    });
  });

  describe('Monaco code splitting', () => {
    it('keeps Monaco out of optimized startup dependencies', async () => {
      delete process.env.ELECTRON;

      const config = await loadViteConfig();

      expect(config.optimizeDeps?.exclude).toContain('monaco-editor');
      expect(config.optimizeDeps?.include ?? []).not.toContain('monaco-editor');
    });

    it('does not force Monaco into a manual chunk that can leak shared code into startup', async () => {
      delete process.env.ELECTRON;

      const config = await loadViteConfig();
      const output = config.build?.rollupOptions?.output;
      const outputOptions = Array.isArray(output) ? output[0] : output;
      const manualChunks = outputOptions?.manualChunks;

      expect(typeof manualChunks).toBe('function');
      if (typeof manualChunks !== 'function') return;

      expect(manualChunks('/repo/node_modules/monaco-editor/esm/vs/editor/editor.api.js', { getModuleIds: function* () {} })).toBeUndefined();
      expect(manualChunks('/repo/src/client/lilka/features/chat/ChatPage.tsx', { getModuleIds: function* () {} })).toBeUndefined();
    });
  });
});
