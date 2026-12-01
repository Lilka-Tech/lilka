import { expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  self: browser,
  document: browser.document,
  navigator: browser.navigator,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0),
  cancelAnimationFrame: clearTimeout,
});
let created = 0;
let disposed = 0;
let layout = 0;
const settings: any[] = [];
const observers: Array<{ callback: () => void; connected: boolean }> = [];
class ControlledResizeObserver {
  record: { callback: () => void; connected: boolean };
  constructor(callback: () => void) {
    this.record = { callback, connected: false };
    observers.push(this.record);
  }
  observe() {
    this.record.connected = true;
  }
  disconnect() {
    this.record.connected = false;
  }
}
Object.assign(globalThis, { ResizeObserver: ControlledResizeObserver });
function resize() {
  for (const observer of observers) if (observer.connected) observer.callback();
}
const model = { text: 'unsaved', undo: ['original'] };
const editor = {
  updateOptions: (options: any) => settings.push(options),
  layout: () => layout++,
  onDidChangeCursorPosition: () => ({ dispose() {} }),
  addAction() {},
  dispose() {
    disposed++;
  },
  getModel: () => model,
};
const defaults = { setCompilerOptions() {}, setDiagnosticsOptions() {} };
mock.module('monaco-editor', () => ({
  editor: {
    create: (_container: unknown, options: any) => {
      settings.push(options);
      created++;
      return editor;
    },
    defineTheme() {},
    setTheme() {},
  },
  typescript: {
    ScriptTarget: { ESNext: 1 },
    ModuleKind: { ESNext: 1 },
    ModuleResolutionKind: { NodeJs: 1 },
    JsxEmit: { ReactJSX: 1 },
    typescriptDefaults: defaults,
    javascriptDefaults: defaults,
  },
  KeyMod: { CtrlCmd: 1, Shift: 2 },
  KeyCode: { KeyL: 3 },
}));
for (const file of ['editor/editor', 'language/css/css', 'language/html/html', 'language/json/json', 'language/typescript/ts'])
  mock.module(`monaco-editor/esm/vs/${file}.worker?worker`, () => ({
    default: class Worker {},
  }));
mock.module('@/client/lilka/contexts/ThemeContext', () => ({
  useTheme: () => ({
    effectiveTheme: 'dark',
    colorTheme: null,
    themeTokens: {},
  }),
}));
const { useMonacoEditor } = await import('@/client/lilka/features/code/hooks/useMonacoEditor');
test('real Monaco hook disables hidden layout and retains the same editor and undo owner', async () => {
  function Probe({ active }: { active: boolean }) {
    const { containerRef } = useMonacoEditor({ active });
    return createElement('div', { ref: containerRef });
  }
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(() => root.render(createElement(Probe, { active: true })));
    expect(created).toBe(1);
    expect(settings[0].automaticLayout).toBe(false);
    expect(observers.filter((entry) => entry.connected)).toHaveLength(1);
    const beforeResize = layout;
    resize();
    expect(layout).toBe(beforeResize + 1);
    const firstLayout = layout;
    await act(() => root.render(createElement(Probe, { active: false })));
    expect(observers.filter((entry) => entry.connected)).toHaveLength(0);
    const hiddenLayout = layout;
    resize();
    observers[0].callback(); // A delivery already queued before disconnect is ignored.
    expect(layout).toBe(hiddenLayout);
    expect(disposed).toBe(0);
    expect(model.text).toBe('unsaved');
    expect(model.undo).toEqual(['original']);
    await act(() => root.render(createElement(Probe, { active: true })));
    expect(created).toBe(1);
    expect(layout).toBeGreaterThan(firstLayout);
    expect(editor.getModel()).toBe(model);
    expect(observers.filter((entry) => entry.connected)).toHaveLength(1);
    const visibleLayout = layout;
    resize();
    expect(layout).toBe(visibleLayout + 1);
  } finally {
    await act(() => root.unmount());
  }
  expect(disposed).toBe(1);
  expect(observers.filter((entry) => entry.connected)).toHaveLength(0);
});
