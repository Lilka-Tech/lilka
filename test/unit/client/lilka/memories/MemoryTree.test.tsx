import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { buildMemoryTree, MemoryTree } from '@/client/lilka/features/memories/components/MemoryTree';

it('groups arbitrary nested paths while keeping the principal out of the folder tree', () => {
  const tree = buildMemoryTree([
    { path: 'memory.md', title: 'Principal' },
    { path: 'workflows/review.md', title: 'Review' },
    { path: 'architecture/runtime/choices.md', title: 'Choices' },
  ]);
  expect(tree.files).toHaveLength(0);
  expect(tree.folders.get('architecture')?.folders.get('runtime')?.files[0]?.path).toBe('architecture/runtime/choices.md');
  expect(tree.folders.get('workflows')?.files[0]?.title).toBe('Review');
});

it('keeps an empty principal selectable and selects file paths rather than display titles', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as unknown as HTMLElement);
  const selected: string[] = [];
  await act(async () =>
    root.render(<MemoryTree records={[{ path: 'workflows/review.md', title: 'Review' }]} selectedPath="memory.md" onSelect={(path) => selected.push(path)} />),
  );
  const buttons = [...host.querySelectorAll('button')];
  expect(buttons[0]?.getAttribute('aria-pressed')).toBe('true');
  await act(async () => buttons[1]?.click());
  expect(selected).toEqual(['workflows/review.md']);
  await act(async () => buttons[0]?.click());
  expect(selected.at(-1)).toBe('memory.md');
  await act(async () => root.unmount());
  await browser.happyDOM.close();
});

it('presents only migration conflicts and resolves the selected source variant', async () => {
  const { MemoryMigrationConflicts } = await import('@/client/lilka/features/memories/components/MemoryMigrationConflicts');
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as unknown as HTMLElement);
  const variants = [
    { path: 'legacy/review.md', source: '/local/wiki/review.md', digest: 'a'.repeat(64), body: 'Local review', status: 'conflict' as const },
    { path: 'legacy/review.md', source: '/harness/memories/review.md', digest: 'b'.repeat(64), body: 'Shared review', status: 'conflict' as const },
    { path: 'legacy/done.md', source: '/local/wiki/done.md', digest: 'c'.repeat(64), body: 'Already migrated', status: 'imported' as const },
  ];
  const selected: string[] = [];
  await act(async () => root.render(<MemoryMigrationConflicts files={variants} editable pending={false} onResolve={(item) => selected.push(item.source)} />));
  expect(host.querySelectorAll('button')).toHaveLength(2);
  expect(host.textContent).not.toContain('Already migrated');
  await act(async () => host.querySelectorAll('button')[1]?.click());
  expect(selected).toEqual(['/harness/memories/review.md']);
  await act(async () => root.render(<MemoryMigrationConflicts files={variants} editable={false} pending={false} onResolve={() => {}} />));
  expect(host.querySelectorAll('button')).toHaveLength(0);
  await act(async () => root.unmount());
  await browser.happyDOM.close();
});
