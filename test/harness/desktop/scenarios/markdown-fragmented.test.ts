import { expect, test } from 'bun:test';
import { startModelFixture } from '../fixtures/model-http';
import {
  assertFragmentedMarkdownDurable,
  assertMarkdownGoldenDom,
  fragmentedMarkdownScenario,
  MARKDOWN_GOLDEN,
  MARKDOWN_UNCLOSED,
  markdownDomDiagnostic,
  readMarkdownGoldenDom,
} from './markdown-fragmented.mjs';

test('fragmented HTTP wire reconstructs exact canonical Unicode/GFM and keeps prompt ordering strict', async () => {
  const scenario = fragmentedMarkdownScenario(),
    fixture = await startModelFixture({ scenario });
  try {
    for (const [index, expected] of [MARKDOWN_GOLDEN, MARKDOWN_UNCLOSED].entries()) {
      const response = await fetch(`${fixture.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'fixture-model', stream: true, messages: [{ role: 'user', content: `GFM_PROMPT_${index}` }] }),
      });
      const wire = await response.text();
      const chunks = wire
        .split('\n')
        .filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
        .map((line) => JSON.parse(line.slice(6)));
      expect(chunks.map((chunk) => chunk.choices?.[0]?.delta?.content ?? '').join('')).toBe(expected);
      expect(scenario.turns[index].chunks.length).toBe(Array.from(expected).length);
    }
    fixture.assertComplete();
  } finally {
    await fixture.close();
  }
});
test('independent semantic GFM oracle rejects missing/reordered structures and unsafe literal code interpretation', () => {
  const good = {
    headings: [],
    chatTitles: [{ text: 'GFM_GOLDEN', tag: 'DIV', directBodyChild: true, weight: '650', blockTags: ['DIV', 'P', 'UL', 'DIV', 'P', 'PRE'] }],
    listItems: ['alpha item', 'beta item'],
    tableRows: [
      ['Name', 'Value'],
      ['unicode', 'π🙂漢字'],
    ],
    links: [{ text: 'fixture link', href: 'https://fixture.invalid/golden' }],
    code: ['const value = "π🙂漢字";\n'],
  };
  expect(assertMarkdownGoldenDom(good)).toBe(true);
  for (const change of [
    (v: any) => (v.chatTitles = []),
    (v: any) => (v.chatTitles[0].text = 'WRONG'),
    (v: any) => (v.chatTitles[0].directBodyChild = false),
    (v: any) => v.chatTitles[0].blockTags.reverse(),
    (v: any) => v.listItems.reverse(),
    (v: any) => v.tableRows.pop(),
    (v: any) => (v.links[0].href = 'https://foreign.invalid'),
    (v: any) => (v.code[0] = 'missing Unicode'),
  ]) {
    const bad = structuredClone(good);
    change(bad);
    expect(() => assertMarkdownGoldenDom(bad)).toThrow('GOLDEN_MISMATCH');
  }
  const unclosed = { headings: [], chatTitles: [], listItems: [], tableRows: [], links: [], code: ['<literal> & untouched\n'] };
  expect(assertMarkdownGoldenDom(unclosed, { unclosed: true })).toBe(true);
  expect(() => assertMarkdownGoldenDom({ ...unclosed, code: [' & untouched\n'] }, { unclosed: true })).toThrow('GOLDEN_MISMATCH');
});

test('packaged driver requires exact canonical assistant/run identity, not only a rendered golden', () => {
  const snapshot = {
    runs: [{ id: 'run', status: 'completed' }],
    messages: [
      { id: 'u', role: 'user', content: JSON.stringify('GFM_PROMPT_0') },
      { id: 'a', role: 'assistant', content: JSON.stringify(MARKDOWN_GOLDEN), generationRunId: 'run', lifecycleStatus: 'completed' },
    ],
  };
  expect(assertFragmentedMarkdownDurable(snapshot, 0, MARKDOWN_GOLDEN)).toMatchObject({ assistantId: 'a', runId: 'run' });
  for (const change of [
    (v: any) => (v.messages[1].content = JSON.stringify('wrong')),
    (v: any) => (v.messages[1].generationRunId = 'foreign'),
    (v: any) => (v.messages[1].lifecycleStatus = 'failed'),
    (v: any) => v.messages.push({ ...v.messages[1], id: 'duplicate' }),
  ]) {
    const bad = structuredClone(snapshot);
    change(bad);
    expect(() => assertFragmentedMarkdownDurable(bad, 0, MARKDOWN_GOLDEN)).toThrow('CANONICAL_MISMATCH');
  }
});

test('failed DOM evidence preserves exact Unicode/code points and bounds corrupt oversized content', () => {
  const value = { headings: ['GFM_GOLDEN'], listItems: [], tableRows: [], links: [], code: ['π🙂漢字\n', 'x'.repeat(100000)] };
  const proof = markdownDomDiagnostic(value);
  expect(proof.code[0].text).toBe('π🙂漢字\n');
  expect(proof.code[0].codePoints).toEqual([960, 128578, 28450, 23383, 10]);
  expect(proof.code[1].text.length).toBe(2048);
  expect(proof.code[1].characters).toBe(100000);
  expect(proof.code[1].truncated).toBe(true);
  expect(JSON.stringify(proof).length).toBeLessThan(10000);
  expect(value.code[1].length).toBe(100000);
});

test('actual chat DOM collector accepts semantic object keys regardless of insertion order but preserves block/array order', async () => {
  const { Window } = await import('happy-dom');
  const window = new Window();
  try {
    window.document.body.innerHTML =
      '<article><div dir="auto"><div style="font-weight:650">GFM_GOLDEN</div><p>GFM_SELECTION_MARKER</p><ul><li>alpha item</li><li>beta item</li></ul><div><table><tr><th>Name</th><th>Value</th></tr><tr><td>unicode</td><td>π🙂漢字</td></tr></table></div><p><a href="https://fixture.invalid/golden">fixture link</a></p><pre><code>const value = "π🙂漢字";\n</code></pre></div></article>';
    const actual = readMarkdownGoldenDom(window.document.querySelector('article'));
    expect(assertMarkdownGoldenDom(actual)).toBe(true);
    const reversed = Object.fromEntries(Object.entries(actual).reverse());
    expect(assertMarkdownGoldenDom(reversed)).toBe(true);
    actual.listItems.reverse();
    expect(() => assertMarkdownGoldenDom(actual)).toThrow('GOLDEN_MISMATCH');
  } finally {
    window.happyDOM.cancelAsync();
  }
});
