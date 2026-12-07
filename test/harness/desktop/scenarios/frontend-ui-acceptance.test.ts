import { expect, mock, test } from 'bun:test';
import {
  activateEditorExplorer,
  assertEditorScrollRetained,
  assertNativeEditorUndoBuffer,
  EDITOR_FILE_OPEN_SELECTOR,
  editorBufferProof,
  editorRetentionFixtureText,
  editorViewportIndices,
  editorVisualLines,
  readEditorViewportDiagnostic,
  wheelEditorToInterior,
} from './editor-retention.mjs';
import { assertBackgroundAbandonUnchanged, focusBackgroundApplyWithTab } from './static-backgrounds.mjs';

test('abandon before Apply never admits an active background mutation; keyboard reachability is bounded', async () => {
  expect(assertBackgroundAbandonUnchanged({ id: 'original' }, { id: 'original' })).toBe(true);
  expect(() => assertBackgroundAbandonUnchanged({ id: 'original' }, { id: 'other' })).toThrow('ABANDON_MUTATED');
  expect(() => assertBackgroundAbandonUnchanged({}, {})).toThrow('ABANDON_MUTATED');
  let tabs = 0;
  const page = {
    keyboard: {
      press: async (key: string) => {
        expect(key).toBe('Tab');
        tabs++;
      },
    },
  };
  expect(await focusBackgroundApplyWithTab(page, { evaluate: async () => tabs === 3 })).toEqual({ keyboard: 'Tab', attempts: 3 });
  tabs = 0;
  await expect(focusBackgroundApplyWithTab(page, { evaluate: async () => false })).rejects.toThrow('NOT_KEYBOARD_REACHABLE');
  expect(tabs).toBe(128);
});
test('multiline editor scroll oracle rejects reset, missing/duplicated lines and out-of-bounds fake windows', () => {
  const text = editorRetentionFixtureText();
  expect(text).toContain('SC08_LINE_0000');
  expect(text).toContain('SC08_LINE_0599');
  expect(text.split('\n').length).toBe(602);
  const before = editorViewportIndices(['// SC08_LINE_0400', '// SC08_LINE_0401', '// SC08_LINE_0402']);
  expect(assertEditorScrollRetained(before, [400, 401, 402])).toBe(true);
  expect(() => assertEditorScrollRetained(before, [0, 1, 2])).toThrow('NOT_RETAINED');
  expect(() => assertEditorScrollRetained(before, [401, 402, 403])).toThrow('NOT_RETAINED');
  for (const lines of [
    ['// SC08_LINE_0400', '// SC08_LINE_0402'],
    ['// SC08_LINE_0400', '// SC08_LINE_0400'],
    ['// SC08_LINE_0599', '// SC08_LINE_0600'],
  ])
    expect(() => editorViewportIndices(lines)).toThrow('NOT_CONTIGUOUS');
});

test('editor public geometry diagnostic preserves recycled DOM order without mutating or sorting it', () => {
  const rows = [
    { textContent: '// SC08_LINE_0402', style: { top: '40px' }, getBoundingClientRect: () => ({ top: 40, bottom: 60, left: 0, right: 100, height: 20 }) },
    { textContent: '// SC08_LINE_0401', style: { top: '20px' }, getBoundingClientRect: () => ({ top: 20, bottom: 40, left: 0, right: 100, height: 20 }) },
  ];
  const node = { getBoundingClientRect: () => ({ top: 0, bottom: 100, left: 0, right: 100 }), querySelectorAll: () => rows, closest: () => null };
  const proof = readEditorViewportDiagnostic(node);
  expect(proof.rows.map((row) => row.top)).toEqual([40, 20]);
  expect(proof.rows.map((row) => row.domIndex)).toEqual([0, 1]);
  expect(() => editorViewportIndices(proof.rows.map((row) => row.text))).toThrow('NOT_CONTIGUOUS');
  expect(rows[0].textContent).toBe('// SC08_LINE_0402');
});

test('visual viewport orders recycled rows geometrically, clips actual scroll viewport and rejects duplicate geometry', () => {
  const row = (text: string, top: number) => ({ text, top, bottom: top + 20, height: 20, domIndex: top });
  const proof = {
    truncated: false,
    viewport: { top: 50, bottom: 110 },
    rows: [row('// SC08_LINE_0402', 90), row('// SC08_LINE_0400', 50), row('// SC08_LINE_0401', 70), row('// SC08_LINE_0399', 30)],
  };
  expect(editorViewportIndices(editorVisualLines(proof))).toEqual([400, 401, 402]);
  expect(proof.rows[0].top).toBe(90);
  expect(() => editorVisualLines({ ...proof, truncated: true })).toThrow('GEOMETRY');
  expect(() => editorVisualLines({ ...proof, rows: [...proof.rows, row('duplicate', 70)] })).toThrow('DUPLICATE');
  expect(() => editorVisualLines({ ...proof, rows: [row('bad', NaN)] })).toThrow('INVALID');
});

test('native wheel loop requires actual decrease and interior, bounded sixteen actions without campaign retry', async () => {
  let actions = 0;
  const result = await wheelEditorToInterior({
    read: async () => (actions < 3 ? [563, 564, 599] : [530, 531, 532]),
    act: async () => {
      actions++;
    },
    pause: async () => {},
  });
  expect(result.indices).toEqual([530, 531, 532]);
  expect(actions).toBe(3);
  let attempts = 0;
  await expect(
    wheelEditorToInterior({
      read: async () => [598, 599],
      act: async () => {
        attempts++;
      },
      pause: async () => {},
      timeoutMs: 2,
    }),
  ).rejects.toThrow('NOT_IN_MIDDLE');
  expect(attempts).toBeLessThanOrEqual(16);
  await expect(wheelEditorToInterior({ read: async () => [400, 401], act: async () => {}, maxActions: 17 })).rejects.toThrow('LIMIT_INVALID');
});

test('wheel abort during read cannot be accepted as an interior viewport', async () => {
  const controller = new AbortController();
  let reads = 0;
  await expect(
    wheelEditorToInterior({
      signal: controller.signal,
      read: async () => {
        if (++reads > 1) controller.abort();
        return reads === 1 ? [563, 599] : [500, 501];
      },
      act: async () => {},
      pause: async () => {},
    }),
  ).rejects.toThrow();
});

test('actual explorer public title selector excludes retained-tab Close and Reload controls and exposes duplicate files', async () => {
  const { Window } = await import('happy-dom');
  const window = new Window();
  try {
    window.document.body.innerHTML =
      '<div role="tab" title="fixture-editor-retention.ts"><button aria-label="Close fixture-editor-retention.ts">x</button><button aria-label="Reload fixture-editor-retention.ts from disk" title="Reload from disk">reload</button></div><aside aria-label="Project explorer"><button title="fixture-editor-retention.ts" aria-label="Abrir o arquivo fixture-editor-retention.ts">fixture-editor-retention.ts</button></aside>';
    const old = [...window.document.querySelectorAll('button')].find((node) =>
      /fixture-editor-retention[.]ts/i.test(node.getAttribute('aria-label') ?? node.textContent ?? ''),
    );
    expect(old?.getAttribute('aria-label')).toBe('Close fixture-editor-retention.ts');
    const exact = window.document.querySelectorAll(EDITOR_FILE_OPEN_SELECTOR);
    expect(exact).toHaveLength(1);
    expect(exact[0].getAttribute('aria-label')).toBe('Abrir o arquivo fixture-editor-retention.ts');
    exact[0].parentElement!.appendChild(exact[0].cloneNode(true));
    expect(window.document.querySelectorAll(EDITOR_FILE_OPEN_SELECTOR)).toHaveLength(2);
  } finally {
    window.happyDOM.cancelAsync();
  }
});

test('smooth scrolling continues beyond 100ms without reinjecting wheel after interior; deadline stays strict', async () => {
  let clock = 0,
    actions = 0,
    polls = 0;
  const result = await wheelEditorToInterior({
    now: () => clock,
    read: async () => {
      if (!actions) return [563, 599];
      polls++;
      const first = Math.max(540, 559 - polls);
      return [first, first + 38];
    },
    act: async () => {
      actions++;
      polls = 0;
    },
    pause: async () => {
      clock += 100;
    },
  });
  expect(actions).toBe(1);
  expect(result.indices).toEqual([540, 578]);
  expect(result.observations[0].settlePolls).toBeGreaterThan(2);
  clock = 0;
  actions = 0;
  let index = 550;
  await expect(
    wheelEditorToInterior({
      now: () => clock,
      timeoutMs: 300,
      read: async () => (actions ? [index--, index + 1] : [563, 599]),
      act: async () => {
        actions++;
      },
      pause: async () => {
        clock += 100;
      },
    }),
  ).rejects.toThrow('NOT_IN_MIDDLE');
  expect(actions).toBe(1);
  clock = 0;
  actions = 0;
  await expect(
    wheelEditorToInterior({
      now: () => clock,
      read: async () => [563, 599],
      act: async () => {
        actions++;
      },
      pause: async () => {
        clock += 100;
      },
    }),
  ).rejects.toThrow('NOT_IN_MIDDLE');
  expect(actions).toBe(16);
});

test('real ReviewPanelViewToggle public Files control resets restored file only after activation, without closing it', async () => {
  const { Window } = await import('happy-dom');
  const browser = new Window();
  const previous = { window: globalThis.window, document: globalThis.document, navigator: globalThis.navigator };
  Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  const React = await import('react');
  mock.module('@/client/lilka/components/atoms/Icon', () => ({ Icon: () => null }));
  const { ReviewPanelViewToggle } = await import('@/client/lilka/features/projects/views/ReviewPanelViewToggle');
  const { createRoot } = await import('react-dom/client');
  try {
    for (const initial of ['files', 'conversations', 'browser'] as const) {
      const host = browser.document.createElement('div');
      browser.document.body.append(host);
      const root = createRoot(host);
      let navigations = 0;
      function Fixture() {
        const [view, setView] = React.useState(initial);
        const [active, setActive] = React.useState('restored-file');
        return React.createElement(
          React.Fragment,
          null,
          React.createElement(ReviewPanelViewToggle, {
            view,
            onViewChange: setView,
            showConversationsOption: true,
            onNavigateToFilesRoot: () => {
              navigations++;
              setActive('__explorer__');
            },
          }),
          React.createElement('output', { 'data-active-file': active }, 'retained-file-tab'),
        );
      }
      await React.act(async () => root.render(React.createElement(Fixture)));
      const page = {
        locator: () => ({
          count: async () => host.querySelectorAll('.lk-work-aux-segment[data-view="files"]').length,
          getAttribute: async (key: string) => host.querySelector('.lk-work-aux-segment[data-view="files"]')!.getAttribute(key),
          locator: (selector: string) => ({
            count: async () => host.querySelectorAll('.lk-work-aux-segment[data-view="files"] ' + selector).length,
            click: async () => {
              await React.act(async () => {
                (host.querySelector('.lk-work-aux-segment[data-view="files"] ' + selector) as HTMLElement).click();
              });
            },
          }),
        }),
      };
      await activateEditorExplorer(page);
      expect(host.querySelector('output')!.getAttribute('data-active-file')).toBe('__explorer__');
      expect(host.querySelector('output')!.textContent).toBe('retained-file-tab');
      expect(navigations).toBe(initial === 'conversations' ? 1 : 2);
      await React.act(async () => root.unmount());
      host.remove();
    }
  } finally {
    Object.assign(globalThis, previous);
    browser.happyDOM.cancelAsync();
  }
});

test('native undo proof overwrites stale clipboard with fresh sentinel, requires full exact buffer and always clears composer', async () => {
  const original = editorRetentionFixtureText();
  for (const mode of ['fresh', 'stale-original', 'sentinel-copy-failed', 'missing-newline', 'middle-mutated'] as const) {
    let focused = '',
      value = '',
      clipboard = original;
    const composer = {
      fill: async (text: string) => {
        value = text;
      },
      inputValue: async () => value,
      focus: async () => {
        focused = 'composer';
      },
    };
    const input = {
      focus: async () => {
        focused = 'editor';
      },
    };
    const keys: string[] = [];
    const page = {
      getByRole: () => composer,
      keyboard: {
        press: async (key: string) => {
          keys.push(key);
          if (key.endsWith('+c')) {
            if (focused === 'composer') {
              if (mode !== 'sentinel-copy-failed') clipboard = value;
            } else if (mode !== 'stale-original')
              clipboard =
                mode === 'missing-newline'
                  ? original.slice(0, -1)
                  : mode === 'middle-mutated'
                    ? original.replace('SC08_LINE_0300', 'SC08_LINE_9999')
                    : original;
          }
          if (key.endsWith('+v')) value = clipboard;
        },
      },
    };
    let proof: any;
    const operation = assertNativeEditorUndoBuffer({
      page,
      input,
      expected: original,
      nonce: 'owned-cycle-fixture',
      onProof: (p: any) => {
        proof = p;
      },
    });
    if (mode === 'fresh') {
      expect((await operation).exact).toBe(true);
      expect(proof.sentinelReplaced).toBe(true);
    } else if (mode === 'sentinel-copy-failed') {
      await expect(operation).rejects.toThrow('SENTINEL_NOT_FRESH');
    } else {
      await expect(operation).rejects.toThrow('EXACT_ORIGINAL');
      expect(proof.exact).toBe(false);
      if (mode === 'stale-original') expect(proof.sentinelReplaced).toBe(false);
    }
    expect(value).toBe('');
    expect(keys.filter((key) => key.endsWith('+c'))).toHaveLength(mode === 'sentinel-copy-failed' ? 1 : 2);
  }
  expect(editorBufferProof(original.slice(0, -1), original).mismatchOffset).toBe(original.length - 1);
  expect(editorBufferProof(original.replace('SC08_LINE_0300', 'SC08_LINE_9999'), original).exact).toBe(false);
});
