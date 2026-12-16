import { plugin } from 'bun';

/**
 * Bun's native loader does not understand Vite query suffixes like `?worker`
 * (e.g. `monaco-editor/esm/vs/editor/editor.worker?worker` in `useMonacoEditor.ts`)
 * or raw/style asset imports executed in headless unit/integration tests.
 */
plugin({
  name: 'lilka-vite-asset-stubs',
  setup(build) {
    // Only stub third-party Monaco `?worker` imports so tests mocking local Vite workers
    // (e.g. `diffSyntaxHighlight.worker?worker` via `mock.module`) are not intercepted.
    build.onResolve({ filter: /^monaco-editor\/.*\?worker(&.*)?$/ }, (args) => ({
      path: args.path,
      namespace: 'lilka-vite-worker',
    }));
    build.onLoad({ filter: /.*/, namespace: 'lilka-vite-worker' }, () => ({
      contents: [
        'export default class StubViteWorker {',
        '  onmessage = null;',
        '  onerror = null;',
        '  postMessage() {}',
        '  terminate() {}',
        '  addEventListener() {}',
        '  removeEventListener() {}',
        '  dispatchEvent() { return false; }',
        '}',
      ].join('\n'),
      loader: 'js',
    }));

    build.onResolve({ filter: /\.(css|scss|less)(\?.*)?$/ }, (args) => ({
      path: args.path,
      namespace: 'lilka-vite-css',
    }));
    build.onLoad({ filter: /.*/, namespace: 'lilka-vite-css' }, () => ({
      contents: 'export default new Proxy({}, { get: (_target, prop) => (typeof prop === "string" ? prop : "") });',
      loader: 'js',
    }));
  },
});
