import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { filterMemoryDirectoryTree, type MemoryDirectoryNode, MemoryTree } from '@/client/lilka/features/memories/components/MemoryTree';

const sampleEntries: MemoryDirectoryNode[] = [
  {
    kind: 'directory',
    name: 'architecture',
    relativePath: 'architecture',
    children: [
      {
        kind: 'directory',
        name: 'runtime',
        relativePath: 'architecture/runtime',
        children: [{ kind: 'file', name: 'choices.md', relativePath: 'architecture/runtime/choices.md', sizeBytes: 120 }],
      },
    ],
  },
  {
    kind: 'directory',
    name: 'empty-dir',
    relativePath: 'empty-dir',
    children: [],
  },
  {
    kind: 'file',
    name: 'notes.md',
    relativePath: 'notes.md',
    sizeBytes: 42,
  },
];

it('filters nested folders and files without inventing virtual entries', () => {
  const filtered = filterMemoryDirectoryTree(sampleEntries, 'choices');
  expect(filtered).toHaveLength(1);
  expect(filtered[0]?.name).toBe('architecture');
  expect(filtered[0]?.children?.[0]?.children?.[0]?.relativePath).toBe('architecture/runtime/choices.md');
});

it('renders actual folders, empty subfolders, and files without a hardcoded Principal memory row', async () => {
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
  await act(async () => root.render(<MemoryTree entries={sampleEntries} selectedPath="notes.md" onSelect={(path) => selected.push(path)} />));
  expect(host.textContent).not.toContain('Principal memory');
  expect(host.textContent).toContain('architecture');
  expect(host.textContent).toContain('empty-dir');
  expect(host.textContent).toContain('choices.md');
  const buttons = [...host.querySelectorAll('button')];
  expect(buttons).toHaveLength(2);
  expect(buttons[1]?.getAttribute('aria-pressed')).toBe('true');
  await act(async () => buttons[0]?.click());
  expect(selected).toEqual(['architecture/runtime/choices.md']);
  await act(async () => root.unmount());
  await browser.happyDOM.close();
});
