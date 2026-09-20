import { describe, expect, it } from 'bun:test';
import type { FileNode } from '@/client/lilka/features/code/hooks/useFileTree';
import { filterFileNodesByTypes, isFileNodeVisibleForTypes, resolveVisibleFileTypes } from '@/client/lilka/features/code/utils/fileViewFilter';

function file(name: string, path = `/root/${name}`): FileNode {
  return { name, path, isDirectory: false };
}
function dir(name: string, children: FileNode[], path = `/root/${name}`): FileNode {
  return { name, path, isDirectory: true, children };
}

function collectNames(nodes: FileNode[]): string[] {
  return nodes.flatMap((node) => (node.isDirectory && node.children ? [node.name, ...collectNames(node.children)] : [node.name]));
}

describe('resolveVisibleFileTypes (preset mapping)', () => {
  // VIEW-05 (Dev/IDE) → all types; VIEW-02 all-types shows everything.
  it('maps the ide preset to every file type', () => {
    expect(resolveVisibleFileTypes('ide').sort()).toEqual(['code', 'image', 'markdown', 'office', 'other', 'video']);
  });

  // VIEW-06 (Doc) → only markdown.
  it('maps the doc preset to markdown only', () => {
    expect(resolveVisibleFileTypes('doc')).toEqual(['markdown']);
  });

  // Finder/enxuto set is documents + media, no code.
  it('maps the finder preset to an enxuto set without code', () => {
    const finder = resolveVisibleFileTypes('finder');
    expect(finder).toContain('markdown');
    expect(finder).not.toContain('code');
  });

  // VIEW-07: explicit manual types override the preset.
  it('lets explicit fileViewTypes override the preset', () => {
    expect(resolveVisibleFileTypes('doc', ['image', 'video'])).toEqual(['image', 'video']);
  });
});

describe('filterFileNodesByTypes', () => {
  // VIEW-02 / VIEW-05: all types selected shows the full tree.
  it('returns the full tree unchanged when every type is selected (ide)', () => {
    const tree = [file('a.md'), file('b.ts'), file('c.png')];
    expect(filterFileNodesByTypes(tree, resolveVisibleFileTypes('ide'))).toBe(tree);
  });

  // VIEW-01 / VIEW-06: doc preset shows only .md files.
  it('shows only markdown files under the doc preset', () => {
    const tree = [file('README.md'), file('index.ts'), file('logo.png'), file('data.json')];
    const filtered = filterFileNodesByTypes(tree, resolveVisibleFileTypes('doc'));
    expect(collectNames(filtered)).toEqual(['README.md']);
  });

  // VIEW-10: non-matching files are hidden but never removed from the source array.
  it('hides non-matching files without mutating or moving the original nodes (VIEW-03, VIEW-10)', () => {
    const original = [file('README.md'), file('index.ts')];
    const snapshotNames = original.map((n) => n.name);
    const snapshotPaths = original.map((n) => n.path);

    const filtered = filterFileNodesByTypes(original, resolveVisibleFileTypes('doc'));

    // original untouched (not moved/duplicated): same order, same references, same length
    expect(original.map((n) => n.name)).toEqual(snapshotNames);
    expect(original.map((n) => n.path)).toEqual(snapshotPaths);
    expect(original).toHaveLength(2);
    // the visible node is the very same object, not a copy at a new path
    expect(filtered[0]).toBe(original[0]);
  });

  // VIEW-03: filtering never duplicates a file — each visible path appears exactly once.
  it('never duplicates a file when filtering', () => {
    const tree = [dir('docs', [file('guide.md', '/root/docs/guide.md'), file('logo.png', '/root/docs/logo.png')]), file('top.md')];
    const filtered = filterFileNodesByTypes(tree, resolveVisibleFileTypes('doc'));
    const names = collectNames(filtered);
    expect(names).toEqual([...new Set(names)]);
    expect(names).toEqual(['docs', 'guide.md', 'top.md']);
  });

  // VIEW-11: a folder whose children all filter out is hidden.
  it('hides folders that become empty after filtering (VIEW-11)', () => {
    const tree = [dir('src', [file('index.ts', '/root/src/index.ts'), file('util.ts', '/root/src/util.ts')]), file('README.md')];
    const filtered = filterFileNodesByTypes(tree, resolveVisibleFileTypes('doc'));
    expect(collectNames(filtered)).toEqual(['README.md']);
  });

  // VIEW-09: the filter only ever hides nodes; it never introduces a node that was not in the
  // input. Secrets (e.g. a .env file) classify as `other` and are hidden under doc/finder, and
  // the filter cannot add a secret node to the tree.
  it('never injects nodes and hides secret-bearing files under doc/finder (VIEW-09)', () => {
    const tree = [file('.env', '/root/.env'), file('secret.key', '/root/secret.key'), file('README.md')];

    const docFiltered = filterFileNodesByTypes(tree, resolveVisibleFileTypes('doc'));
    expect(collectNames(docFiltered)).toEqual(['README.md']);

    const finderFiltered = filterFileNodesByTypes(tree, resolveVisibleFileTypes('finder'));
    expect(collectNames(finderFiltered)).not.toContain('.env');
    expect(collectNames(finderFiltered)).not.toContain('secret.key');

    // no output node exists that was not present in the input (no injection)
    const inputPaths = new Set(['/root/.env', '/root/secret.key', '/root/README.md']);
    for (const node of [...docFiltered, ...finderFiltered]) {
      expect(inputPaths.has(node.path)).toBe(true);
    }
  });

  // VIEW-08: editing is orthogonal — a visible file is returned as-is so it stays editable.
  it('keeps a visible file editable by returning it intact (VIEW-08)', () => {
    const node = file('README.md');
    const [visible] = filterFileNodesByTypes([node], resolveVisibleFileTypes('doc'));
    expect(visible).toBe(node);
  });

  it('classifies a single node against the selected types', () => {
    expect(isFileNodeVisibleForTypes('README.md', ['markdown'])).toBe(true);
    expect(isFileNodeVisibleForTypes('index.ts', ['markdown'])).toBe(false);
  });
});
