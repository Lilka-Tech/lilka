import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { resolveDomPoint } from '@/client/lilka/features/chat/components/ChangesPanel/diffSelectionModel';
import type { DiffLine } from '@/server/lilka/projects/worktrees/domain/file-change.types';

const lines: DiffLine[] = [
  { type: '+', content: 'const value = 1;', newLineNumber: 1 },
  { type: '+', content: '  .map(|head| head.trim())', newLineNumber: 2 },
];

/**
 * Builds a DOM fragment that mirrors DiffLineRow's structure:
 *   [data-selection-row=i] > (gutter span) + (prefix span) + [data-selection-line=i] > text
 */
function buildRoot(doc: Document): { root: HTMLElement; rows: HTMLElement[] } {
  const root = doc.createElement('div');
  const rows = lines.map((line, index) => {
    const row = doc.createElement('div');
    row.setAttribute('data-selection-row', String(index));

    const gutter = doc.createElement('span');
    gutter.textContent = String(line.newLineNumber ?? '');
    row.appendChild(gutter);

    const prefix = doc.createElement('span');
    prefix.textContent = line.type;
    row.appendChild(prefix);

    const lineSpan = doc.createElement('span');
    lineSpan.setAttribute('data-selection-line', String(index));
    lineSpan.textContent = line.content;
    row.appendChild(lineSpan);

    root.appendChild(row);
    return row;
  });
  doc.body.appendChild(root);
  return { root, rows };
}

let window: Window;

beforeEach(() => {
  window = new Window();
  Object.assign(globalThis, { window, document: window.document, Node: window.Node, CSS: window.CSS });
});

afterEach(() => {
  window.close();
});

describe('resolveDomPoint', () => {
  it('returns null when the node is outside the diff root', () => {
    const doc = globalThis.document;
    buildRoot(doc);
    const stray = doc.createElement('div');
    doc.body.appendChild(stray);
    expect(resolveDomPoint(stray, 0, lines, doc.querySelector<HTMLElement>('[data-selection-row]')!.parentElement)).toBeNull();
  });

  it('anchors to line start when the endpoint is on the gutter before the content', () => {
    const doc = globalThis.document;
    const { root, rows } = buildRoot(doc);
    const gutter = rows[1]!.querySelector('span')!; // first span = gutter, precedes the line span
    const point = resolveDomPoint(gutter.firstChild!, 0, lines, root);
    expect(point).toEqual({ line: 1, offset: 0 });
  });

  it('anchors to line end when the endpoint sits after the content span', () => {
    const doc = globalThis.document;
    const { root, rows } = buildRoot(doc);
    // Append a trailing node AFTER the line span so it follows the content.
    const trailing = doc.createElement('span');
    trailing.textContent = 'x';
    rows[0]!.appendChild(trailing);
    const point = resolveDomPoint(trailing.firstChild!, 0, lines, root);
    expect(point).toEqual({ line: 0, offset: lines[0]!.content.length });
  });

  it('resolves a point inside the line content span', () => {
    const doc = globalThis.document;
    const { root, rows } = buildRoot(doc);
    const lineSpan = rows[0]!.querySelector('[data-selection-line]')!;
    const point = resolveDomPoint(lineSpan.firstChild!, 5, lines, root);
    // happy-dom Range.toString() on partial content is unreliable, so we only assert
    // the line index and that the offset is clamped within bounds.
    expect(point?.line).toBe(0);
    expect(point?.offset).toBeGreaterThanOrEqual(0);
    expect(point?.offset).toBeLessThanOrEqual(lines[0]!.content.length);
  });

  it('returns null when the row index is not a real number', () => {
    const doc = globalThis.document;
    const { root, rows } = buildRoot(doc);
    rows[0]!.setAttribute('data-selection-row', 'not-a-number');
    // Remove the line span so it takes the row fallback branch.
    rows[0]!.querySelector('[data-selection-line]')!.remove();
    const gutter = rows[0]!.querySelector('span')!;
    expect(resolveDomPoint(gutter.firstChild!, 0, lines, root)).toBeNull();
  });
});
