import { expect, it } from 'bun:test';
import { historyAccessibilityPolicy, historyAccessibilityText, historyAccessibilityTextCapture } from '@/client/lilka/electron/history-accessibility-policy';

it('does not discard positive password evidence when the selected window title differs', () => {
  const tree = { role: 'window', name: 'old title', actionable: false, children: [{ role: 'securetextfield', actionable: true }] };
  expect(historyAccessibilityPolicy({ ok: true, source: 'ax', app: 'fixture', tree }, 'new title')).toEqual({ sensitive: true, tree: null });
  expect(historyAccessibilityPolicy({ ok: true, source: 'ax', app: 'fixture', tree }, 'old title')).toEqual({ sensitive: true, tree: null });
  const ordinary = { role: 'window', name: 'title', actionable: false };
  expect(historyAccessibilityPolicy({ ok: true, source: 'ax', app: 'fixture', tree: ordinary }, 'title')).toEqual({ sensitive: false, tree: ordinary });
  expect(historyAccessibilityPolicy({ ok: true, source: 'ax', app: 'fixture', tree: ordinary }, 'other')).toEqual({ sensitive: false, tree: null });
  expect(historyAccessibilityPolicy(null, 'title')).toEqual({ sensitive: false, tree: null });
});

it('bounds tree text before traversing the remaining content', () => {
  const root = { role: 'window', actionable: false, name: 'root', value: 'value', children: [{ role: 'text', actionable: false, name: 'child' }] };
  expect(historyAccessibilityText(root)).toBe('root\nvalue\nchild');
  expect(historyAccessibilityText(root, 7)).toBe('root\nva');
  const bounded = {
    role: 'text',
    actionable: false,
    name: 'x'.repeat(100_001),
    get children(): never {
      throw new Error('Past text budget');
    },
  };
  expect(historyAccessibilityText(bounded).length).toBe(100_000);
  expect(() => historyAccessibilityText(root, Infinity)).toThrow('budget');
  const unicode = { role: 'text', actionable: false, name: 'a😀b', value: 'later' };
  expect(historyAccessibilityText(unicode, 2)).toBe('a');
  expect(historyAccessibilityText(unicode, 3)).toBe('a😀');
  expect(historyAccessibilityTextCapture(unicode, 2)).toEqual({ text: 'a', limitReached: true });
  expect(historyAccessibilityTextCapture(root).limitReached).toBe(false);
});
