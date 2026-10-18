import { afterAll, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';

const browser = new Window();
const globalKeys = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const originalGlobals = new Map(globalKeys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
afterAll(() => {
  for (const key of globalKeys) {
    const descriptor = originalGlobals.get(key);
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  browser.happyDOM.abort();
});
Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
let theme = 'dark';
let creations = 0;
let disposals = 0;
let setValues = 0;
const models: Array<{ text: string; change: () => void; disposed: boolean }> = [];
mock.module('@/client/lilka/contexts/ThemeContext', () => ({ useTheme: () => ({ effectiveTheme: theme }) }));
mock.module('@/client/lilka/features/code/hooks/useMonacoEditor', () => ({ defineLilkaMonacoTheme: () => {} }));
mock.module('monaco-editor', () => ({
  Uri: { file: (path: string) => path },
  editor: {
    setTheme: () => {},
    create: () => {
      creations++;
      let current: unknown;
      return {
        setModel: (model: unknown) => {
          current = model;
        },
        getModel: () => current,
        dispose: () => {
          disposals++;
        },
      };
    },
    createModel: (text: string) => {
      const state = { text, change: () => {}, disposed: false };
      models.push(state);
      return {
        getValue: () => state.text,
        setValue: (value: string) => {
          setValues++;
          state.text = value;
          state.change();
        },
        onDidChangeContent: (callback: () => void) => {
          state.change = callback;
          return {
            dispose: () => {
              state.change = () => {};
            },
          };
        },
        dispose: () => {
          state.disposed = true;
        },
      };
    },
  },
}));
const { createRoot } = await import('react-dom/client');
const { PlainTextMonacoEditor } = await import('@/client/lilka/features/code/documents/components/PlainTextMonacoEditor');

it('keeps the controlled editor alive while typing and updating theme, then replaces it only for a new file', async () => {
  const container = browser.document.createElement('div');
  browser.document.body.appendChild(container);
  const root = createRoot(container);
  let replace!: (value: string) => void;
  function Controlled({ path }: { path: string }) {
    const [value, setValue] = useState('initial');
    replace = setValue;
    return <PlainTextMonacoEditor path={path} value={value} onChange={setValue} />;
  }
  try {
    await act(async () => root.render(<Controlled path="/tmp/qa-a.md" />));
    const original = models[0]!;
    for (const text of ['Q', 'QA_', 'QA_EDIT_OK']) {
      await act(async () => {
        original.text = text;
        original.change();
      });
    }
    expect(creations).toBe(1);
    expect(disposals).toBe(0);
    expect(setValues).toBe(0);
    expect(original.text).toBe('QA_EDIT_OK');
    theme = 'light';
    await act(async () => root.render(<Controlled path="/tmp/qa-a.md" />));
    expect(creations).toBe(1);
    await act(async () => replace('external update'));
    expect(original.text).toBe('external update');
    expect(setValues).toBe(1);
    await act(async () => root.render(<Controlled path="/tmp/qa-b.md" />));
    expect(original.disposed).toBe(true);
    expect(creations).toBe(2);
    expect(models[1]!.text).toBe('external update');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
  expect(disposals).toBe(2);
});

it('ignores delayed local acknowledgements while accepting a later external revert', async () => {
  const container = browser.document.createElement('div');
  browser.document.body.appendChild(container);
  const root = createRoot(container);
  const emitted: string[] = [];
  const onChange = (value: string) => {
    emitted.push(value);
  };
  const beforeSetValues = setValues;
  const beforeModels = models.length;
  const render = (value: string) => root.render(<PlainTextMonacoEditor path="/tmp/qa-deferred.md" value={value} onChange={onChange} />);
  try {
    await act(async () => render(''));
    const model = models[beforeModels]!;
    // Two native model events precede the parent's first acknowledgement.
    await act(async () => {
      model.text = 'A';
      model.change();
      model.text = 'AB';
      model.change();
    });
    expect(emitted).toEqual(['A', 'AB']);
    await act(async () => render('A'));
    expect(model.text).toBe('AB');
    expect(setValues).toBe(beforeSetValues);
    await act(async () => render('AB'));
    expect(model.text).toBe('AB');
    expect(setValues).toBe(beforeSetValues);
    // A is now external, rather than a still-pending local echo.
    await act(async () => render('A'));
    expect(model.text).toBe('A');
    expect(setValues).toBe(beforeSetValues + 1);
    expect(emitted).toEqual(['A', 'AB']);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
