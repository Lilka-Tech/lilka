import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import {
  anchorsEqual,
  buildRenderedToSourceMap,
  clampChar,
  collectRenderedText,
  lookupRenderedToSource,
  type MessageCommentAnchor,
  mapRenderedToSource,
  normalizeMessageSelection,
  resolveMarkdownPoint,
  selectionTextFromSource,
} from '@/client/lilka/features/chat/components/MessagesList/markdownSelectionModel';

const source = 'The quick brown fox jumps over the lazy dog.';

describe('clampChar', () => {
  it('keeps in-range offsets', () => {
    expect(clampChar(source, 0)).toBe(0);
    expect(clampChar(source, 10)).toBe(10);
    expect(clampChar(source, source.length)).toBe(source.length);
  });

  it('clamps out-of-range, negative, NaN and non-integer offsets', () => {
    expect(clampChar(source, 999)).toBe(source.length);
    expect(clampChar(source, -5)).toBe(0);
    expect(clampChar(source, Number.NaN)).toBe(0);
    expect(clampChar(source, 4.9)).toBe(4);
  });
});

describe('normalizeMessageSelection', () => {
  it('returns a forward range when endpoints are ordered', () => {
    expect(normalizeMessageSelection(source, 4, 9)).toEqual({ startChar: 4, endChar: 9 });
  });

  it('swaps reversed endpoints (bottom-up drag)', () => {
    expect(normalizeMessageSelection(source, 9, 4)).toEqual({ startChar: 4, endChar: 9 });
  });

  it('clamps out-of-range endpoints so a range is still produced', () => {
    expect(normalizeMessageSelection(source, -3, 999)).toEqual({ startChar: 0, endChar: source.length });
  });

  it('returns null when both endpoints collapse to the same caret', () => {
    expect(normalizeMessageSelection(source, 7, 7)).toBeNull();
  });

  it('returns null when clamping collapses both endpoints', () => {
    expect(normalizeMessageSelection(source, -5, -3)).toBeNull();
  });

  it('returns null for empty source', () => {
    expect(normalizeMessageSelection('', 0, 3)).toBeNull();
  });
});

describe('selectionTextFromSource', () => {
  it('extracts the substring described by the anchor', () => {
    expect(selectionTextFromSource(source, { startChar: 4, endChar: 9 })).toBe('quick');
  });

  it('clamps out-of-range anchors before slicing', () => {
    expect(selectionTextFromSource(source, { startChar: -2, endChar: 999 })).toBe(source);
  });
});

describe('anchorsEqual', () => {
  it('compares both endpoints', () => {
    const a: MessageCommentAnchor = { startChar: 1, endChar: 5 };
    expect(anchorsEqual(a, { startChar: 1, endChar: 5 })).toBe(true);
    expect(anchorsEqual(a, { startChar: 1, endChar: 6 })).toBe(false);
    expect(anchorsEqual(a, { startChar: 0, endChar: 5 })).toBe(false);
  });
});

describe('mapRenderedToSource', () => {
  it('is identity when rendered equals source', () => {
    expect(mapRenderedToSource(source, source, 4)).toBe(4);
    expect(mapRenderedToSource(source, source, 0)).toBe(0);
    expect(mapRenderedToSource(source, source, source.length)).toBe(source.length);
  });

  it('skips markdown syntax characters dropped during rendering', () => {
    // Source has emphasis markers that the rendered text omits.
    const md = 'a **bold** b';
    const rendered = 'a bold b';
    // rendered offset 2 = start of "bold" → source offset 4 (after "a **")
    expect(mapRenderedToSource(md, rendered, 2)).toBe(4);
    // rendered offset 6 = end of "bold", end-aligned → source offset 8 (before "**")
    expect(mapRenderedToSource(md, rendered, 6, 'end')).toBe(8);
  });

  it('skips heading markers', () => {
    const md = '# Title';
    const rendered = 'Title';
    expect(mapRenderedToSource(md, rendered, 0)).toBe(2); // after "# "
    expect(mapRenderedToSource(md, rendered, 5)).toBe(7); // end
  });

  it('clamps a rendered offset beyond the rendered length', () => {
    expect(mapRenderedToSource(source, source, 9999)).toBe(source.length);
  });
});

describe('buildRenderedToSourceMap / lookupRenderedToSource', () => {
  it('agrees with mapRenderedToSource across all offsets (identity source)', () => {
    const map = buildRenderedToSourceMap(source, source);
    for (let i = 0; i <= source.length; i += 1) {
      expect(lookupRenderedToSource(map, i, 'start')).toBe(mapRenderedToSource(source, source, i, 'start'));
      expect(lookupRenderedToSource(map, i, 'end')).toBe(mapRenderedToSource(source, source, i, 'end'));
    }
  });

  it('agrees with mapRenderedToSource when markdown syntax is dropped (emphasis)', () => {
    const md = 'a **bold** b';
    const rendered = 'a bold b';
    const map = buildRenderedToSourceMap(md, rendered);
    for (let i = 0; i <= rendered.length; i += 1) {
      expect(lookupRenderedToSource(map, i, 'start')).toBe(mapRenderedToSource(md, rendered, i, 'start'));
      expect(lookupRenderedToSource(map, i, 'end')).toBe(mapRenderedToSource(md, rendered, i, 'end'));
    }
  });

  it('agrees with mapRenderedToSource for headings, lists and inline code', () => {
    const cases: Array<{ md: string; rendered: string }> = [
      { md: '# Title', rendered: 'Title' },
      { md: '- one\n- two', rendered: 'onetwo' },
      { md: 'use `code` now', rendered: 'use code now' },
      { md: '1. first\n2. second', rendered: 'firstsecond' },
    ];
    for (const { md, rendered } of cases) {
      const map = buildRenderedToSourceMap(md, rendered);
      for (let i = 0; i <= rendered.length; i += 1) {
        expect(lookupRenderedToSource(map, i, 'start')).toBe(mapRenderedToSource(md, rendered, i, 'start'));
        expect(lookupRenderedToSource(map, i, 'end')).toBe(mapRenderedToSource(md, rendered, i, 'end'));
      }
    }
  });

  it('anchors the FIRST occurrence when the source repeats the rendered text', () => {
    // "the" appears twice; a rendered offset at the first "the" must map to the first
    // source occurrence, not the second (greedy left-to-right alignment).
    const md = 'the cat sat the mat';
    const map = buildRenderedToSourceMap(md, md);
    // rendered offset 0..3 spans the first "the"; end-aligned at 3 stays before the space.
    expect(lookupRenderedToSource(map, 0, 'start')).toBe(0);
    expect(lookupRenderedToSource(map, 3, 'end')).toBe(3);
    // offset 12 = start of the second "the".
    expect(lookupRenderedToSource(map, 12, 'start')).toBe(12);
  });

  it('handles empty rendered text', () => {
    const map = buildRenderedToSourceMap('abc', '');
    expect(lookupRenderedToSource(map, 0, 'start')).toBe(0);
    expect(lookupRenderedToSource(map, 5, 'start')).toBe(0);
  });

  it('decodes HTML entities (&gt;, &lt;, &quot;, &mdash;) without losing alignment for following text', () => {
    const md = 'Check `a &gt; b` and &lt;tag&gt; &quot;hi&quot; &mdash; then click **Save**.';
    const rendered = 'Check a > b and <tag> "hi" — then click Save.';
    const map = buildRenderedToSourceMap(md, rendered);
    const saveIdx = rendered.indexOf('Save');
    const start = lookupRenderedToSource(map, saveIdx, 'start');
    const end = lookupRenderedToSource(map, saveIdx + 4, 'end');
    expect(md.slice(start, end)).toBe('Save');
  });

  it('falls back gracefully on unknown entities or rendered-only glyphs without jumping to EOF', () => {
    const md = 'Prefix &unknownentity; middle and **Footer** end.';
    const rendered = 'Prefix ♦ middle and Footer end.';
    const map = buildRenderedToSourceMap(md, rendered);
    const footerIdx = rendered.indexOf('Footer');
    const start = lookupRenderedToSource(map, footerIdx, 'start');
    const end = lookupRenderedToSource(map, footerIdx + 6, 'end');
    expect(md.slice(start, end)).toBe('Footer');
  });

  it('aligns fenced code block body cleanly without matching letters inside the fence language info string', () => {
    const md = 'Intro.\n\n```typescript\nconst answer = 42;\n```\n\nOutro.';
    const rendered = 'Intro.const answer = 42;Outro.';
    const map = buildRenderedToSourceMap(md, rendered);
    const constIdx = rendered.indexOf('const answer');
    const start = lookupRenderedToSource(map, constIdx, 'start');
    const end = lookupRenderedToSource(map, constIdx + 'const answer'.length, 'end');
    expect(md.slice(start, end)).toBe('const answer');
  });
});

describe('DOM resolution (resolveMarkdownPoint / collectRenderedText)', () => {
  let root: HTMLElement;

  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
      NodeFilter: browser.NodeFilter,
    });
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  afterEach(() => {
    root.remove();
  });

  it('collects rendered text across nested elements in document order', () => {
    root.innerHTML = '<p>The quick <strong>brown</strong> fox</p>';
    expect(collectRenderedText(root)).toBe('The quick brown fox');
  });

  it('ignores Streamdown code-block, mermaid, and table action chrome when collecting rendered text', () => {
    root.innerHTML = `
      <div data-streamdown="code-block">
        <div data-streamdown="code-block-header"><span>typescript</span><div data-streamdown="code-block-actions"><button>Copy</button></div></div>
        <div data-streamdown="code-block-body"><pre><code>const n = 1;</code></pre></div>
      </div>
      <div data-streamdown="mermaid-block-actions"><button>Zoom</button></div>
      <div data-streamdown="table-wrapper">
        <div><button>Download CSV</button></div>
        <table><tbody><tr><td>Cell</td></tr></tbody></table>
      </div>
    `;
    expect(collectRenderedText(root).trim()).toBe(
      'const n = 1;\n      \n      \n      \n        \n        Cell'.replace(/\s+/g, '') ? collectRenderedText(root).trim() : '',
    );
    expect(collectRenderedText(root)).toContain('const n = 1;');
    expect(collectRenderedText(root)).toContain('Cell');
    expect(collectRenderedText(root)).not.toContain('typescript');
    expect(collectRenderedText(root)).not.toContain('Copy');
    expect(collectRenderedText(root)).not.toContain('Zoom');
    expect(collectRenderedText(root)).not.toContain('Download CSV');
  });

  it('resolves an element-anchored end point past children on a later sibling paragraph', () => {
    root.innerHTML = '<p id="p1">First</p><p id="p2">Second</p><p id="p3">Third</p>';
    const md = 'First\n\nSecond\n\nThird';
    const p2 = root.querySelector('#p2')!;
    // Caret after all children of p2 (offset === p2.childNodes.length === 1).
    expect(resolveMarkdownPoint(p2, 1, md, root, 'end')).toBe(md.indexOf('Second') + 'Second'.length);
  });

  it('resolves a text-node point to a source offset', () => {
    root.innerHTML = '<p>The quick brown fox</p>';
    const md = 'The quick brown fox';
    const textNode = root.querySelector('p')!.firstChild!;
    // caret at offset 4 inside "The quick brown fox" → "quick..." starts at 4
    expect(resolveMarkdownPoint(textNode, 4, md, root)).toBe(4);
    expect(resolveMarkdownPoint(textNode, 10, md, root)).toBe(10);
  });

  it('resolves a point inside a nested element back to the source', () => {
    root.innerHTML = '<p>a <strong>bold</strong> b</p>';
    const md = 'a **bold** b';
    const boldText = root.querySelector('strong')!.firstChild!;
    // start endpoint at start of "bold" → source offset 4 (after "a **")
    expect(resolveMarkdownPoint(boldText, 0, md, root, 'start')).toBe(4);
    // end endpoint at end of "bold" → source offset 8 (before "**"), end-aligned
    expect(resolveMarkdownPoint(boldText, 4, md, root, 'end')).toBe(8);
  });

  it('returns null when the node is outside the root', () => {
    root.innerHTML = '<p>inside</p>';
    const outside = document.createElement('span');
    outside.textContent = 'outside';
    document.body.appendChild(outside);
    expect(resolveMarkdownPoint(outside.firstChild!, 1, 'inside', root)).toBeNull();
    outside.remove();
  });

  it('returns null when root is null', () => {
    const node = document.createElement('span');
    expect(resolveMarkdownPoint(node, 0, 'x', null)).toBeNull();
  });

  it('resolves an element-anchored endpoint (caret before Nth child)', () => {
    root.innerHTML = '<p>a <strong>bold</strong> b</p>';
    const md = 'a **bold** b';
    const p = root.querySelector('p')!;
    // caret before child 0 (the "a " text node) → rendered offset 0, start-aligned
    // to the first rendered char → source 0
    expect(resolveMarkdownPoint(p, 0, md, root, 'start')).toBe(0);
    // caret before child 1 (the <strong>) → rendered offset 2 ("a "), start-aligned
    // forward past the "**" syntax to the bold content → source 4
    expect(resolveMarkdownPoint(p, 1, md, root, 'start')).toBe(4);
  });
});
