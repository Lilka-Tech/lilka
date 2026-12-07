import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { assertIntralotUiBlocks, collectIntralotUiBlocks } from './replay-intralot.mjs';

const expected = [
  { kind: 'text', text: 'INTRALOT_A' },
  { kind: 'reasoning', text: 'INTRALOT_REASONING' },
  { kind: 'text', text: 'INTRALOT_BINTRALOT_FINAL' },
];
test('ordered semantic UI oracle rejects reorder, omission and duplicate text or reasoning', () => {
  expect(assertIntralotUiBlocks(expected)).toEqual(expected);
  for (const blocks of [
    [expected[1], expected[0], expected[2]],
    expected.slice(1),
    [expected[0], expected[2]],
    [expected[0], expected[0], ...expected.slice(1)],
    [expected[0], expected[1], expected[1], expected[2]],
    [{ kind: 'text', text: 'INTRALOT_AINTRALOT_BINTRALOT_FINAL' }],
  ])
    expect(() => assertIntralotUiBlocks(blocks)).toThrow('SEMANTIC_BLOCKS_NOT_EXACT');
});
test('public article DOM collector separates data-reasoning-part from ordered markdown text nodes', () => {
  const window = new Window();
  window.document.body.innerHTML =
    '<article class="lk-agent-response"><header>Assistant</header><div><p>INTRALOT_A</p><div data-reasoning-part><div>INTRALOT_REASONING</div></div><p>INTRALOT_BINTRALOT_FINAL</p><button>Copy</button></div></article>';
  const root = window.document.querySelector('article.lk-agent-response');
  expect(collectIntralotUiBlocks(root)).toEqual(expected);
  expect(assertIntralotUiBlocks(collectIntralotUiBlocks(root))).toEqual(expected);
  root.querySelector('[data-reasoning-part]')!.removeAttribute('data-reasoning-part');
  expect(() => assertIntralotUiBlocks(collectIntralotUiBlocks(root))).toThrow();
  window.happyDOM.cancelAsync();
});
