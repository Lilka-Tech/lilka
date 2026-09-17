/**
 * Selection model for commenting on a rendered agent response.
 *
 * Unlike the diff model — which anchors to a flat list of {line, offset} rows —
 * an agent reply is rendered as arbitrary markdown (react-markdown output: nested
 * paragraphs, lists, code blocks, tables). There is no stable "line" concept over
 * that DOM tree, so selections are anchored to a **character range in the markdown
 * source text**: `{ startChar, endChar }`.
 *
 * The rendered DOM is walked to build a mapping from DOM text nodes back to source
 * offsets: react-markdown preserves the source text content of leaf nodes, so the
 * concatenation of the visible text nodes (in document order) is a subsequence of
 * the source. We resolve a DOM point to a source offset by locating the source of
 * the enclosing text node and adding the caret offset within it.
 */

export type MessageCommentAnchor = { startChar: number; endChar: number };

/** Decorative UI inside a selection root that must not participate in source mapping. */
export const MESSAGE_SELECTION_CHROME_SELECTOR =
  '[data-message-selection-chrome], [data-message-selection-stick], [data-diff-selection-ui="stick"]';

export function isMessageSelectionChrome(element: Element | null | undefined): boolean {
  return Boolean(element?.closest(MESSAGE_SELECTION_CHROME_SELECTOR));
}

export type PinnedMessageComment = {
  id: string;
  anchor: MessageCommentAnchor;
  segmentKey: string;
  selectedText: string;
  comment: string;
};

/** Clamps a (possibly NaN/negative/out-of-range) character offset into [0, length]. */
export function clampChar(source: string, char: number): number {
  if (!Number.isFinite(char)) return 0;
  return Math.max(0, Math.min(source.length, Math.trunc(char)));
}

/**
 * Normalizes a raw {start, end} character pair into a valid, forward, non-empty
 * range within the source. Offsets are clamped to source bounds and endpoints are
 * swapped when reported in reverse (e.g. a bottom-up drag). Returns null when the
 * two endpoints collapse onto the same caret, or when the source is empty.
 */
export function normalizeMessageSelection(source: string, start: number, end: number): MessageCommentAnchor | null {
  if (source.length === 0) return null;
  const a = clampChar(source, start);
  const b = clampChar(source, end);
  if (a === b) return null;
  return a < b ? { startChar: a, endChar: b } : { startChar: b, endChar: a };
}

/** Extracts the source substring described by a (already normalized) anchor. */
export function selectionTextFromSource(source: string, anchor: MessageCommentAnchor): string {
  return source.slice(clampChar(source, anchor.startChar), clampChar(source, anchor.endChar));
}

/** True when the two anchors describe the same character range. */
export function anchorsEqual(a: MessageCommentAnchor, b: MessageCommentAnchor): boolean {
  return a.startChar === b.startChar && a.endChar === b.endChar;
}

/**
 * Resolves a DOM point (node + intra-node offset) to a character offset in the
 * markdown source.
 *
 * The mapping strategy: within `root`, the visible text nodes in document order
 * concatenate to a string that appears verbatim in `source`. We compute the length
 * of all text preceding `node` (its "rendered prefix"), then locate that rendered
 * prefix inside the source to translate the rendered offset into a source offset.
 *
 * Returns null when the node is not inside the diff/markdown root, or when the
 * rendered text cannot be located in the source.
 */
function normalizeNewlines(value: string): string {
  return value.replace(/\r\n/g, '\n');
}

function isPlainTextSurface(source: string, rendered: string): boolean {
  return normalizeNewlines(source) === normalizeNewlines(rendered);
}

export function resolveMarkdownPoint(node: Node, offset: number, source: string, root: HTMLElement | null, align: 'start' | 'end' = 'start'): number | null {
  if (!root) return null;
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!element || !root.contains(element)) return null;
  if (isMessageSelectionChrome(element)) return null;

  const renderedOffset = renderedOffsetOfPoint(root, node, offset);
  if (renderedOffset === null) return null;

  const rendered = collectRenderedText(root);
  if (isPlainTextSurface(source, rendered)) {
    return clampChar(source, renderedOffset);
  }
  return mapRenderedToSource(source, rendered, renderedOffset, align);
}

function caretPointAt(doc: Document, x: number, y: number): { node: Node; offset: number } | null {
  const caretApi = doc as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const position = caretApi.caretPositionFromPoint?.(x, y);
  if (position) return { node: position.offsetNode, offset: position.offset };
  const range = caretApi.caretRangeFromPoint?.(x, y);
  if (range) return { node: range.startContainer, offset: range.startOffset };
  return null;
}

/** Resolves a viewport point to a source offset, nudging when the pointer sits on selection chrome. */
export function resolveSourcePointFromPointer(
  x: number,
  y: number,
  source: string,
  root: HTMLElement,
  align: 'start' | 'end',
): number | null {
  const doc = root.ownerDocument;
  if (!doc) return null;
  const yOffsets = [0, -8, 8, -16, 16, -24, 24, -32, 32, -48, 48];
  for (const dy of yOffsets) {
    for (const dx of [0, -6, 6]) {
      const point = caretPointAt(doc, x + dx, y + dy);
      if (!point) continue;
      const resolved = resolveMarkdownPoint(point.node, point.offset, source, root, align);
      if (resolved !== null) return resolved;
    }
  }
  return null;
}

/**
 * Length of rendered text that precedes the given DOM point, walking text nodes in
 * document order.
 *
 * - Text node endpoint: sum the lengths of every earlier text node, then add the
 *   intra-node caret `offset`.
 * - Element endpoint: the caret sits before the element's `offset`-th child, so we
 *   sum the lengths of every text node that ends at or before that boundary. We
 *   resolve the boundary node and count text nodes strictly before it.
 */
function renderedOffsetOfPoint(root: HTMLElement, node: Node, offset: number): number | null {
  const doc = root.ownerDocument;
  if (!doc) return null;

  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element;
    // Boundary node: caret before `offset`-th child. When offset is past the end,
    // the boundary is "after all children" — count the whole subtree.
    const boundary = el.childNodes[offset] ?? null;
    return renderedTextBefore(root, doc, boundary, el);
  }

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let total = 0;
  let current = walker.nextNode();
  while (current) {
    const parent = current.parentElement;
    if (!isMessageSelectionChrome(parent)) {
      if (current === node) return total + clampInt(offset, 0, current.textContent?.length ?? 0);
      total += current.textContent?.length ?? 0;
    }
    current = walker.nextNode();
  }
  return null;
}

/**
 * Sum of the lengths of text nodes that occur before `boundary` in document order.
 * When `boundary` is null the caret is after all of `container`'s children, so every
 * text node within `container`'s subtree (and none after it) is counted.
 *
 * A text node counts when it starts before the boundary point. For an element
 * boundary that means the text node precedes the boundary element in document order
 * and is not contained within it.
 */
function renderedTextBefore(root: HTMLElement, doc: Document, boundary: Node | null, container: Element): number {
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let total = 0;
  let current = walker.nextNode();
  while (current) {
    if (boundary) {
      // Stop once we reach or pass the boundary node (text inside the boundary, or
      // anything at/after it, is excluded).
      if (boundary.contains(current) || !isBefore(current, boundary)) break;
    } else {
      // No boundary: include the whole container subtree, stop once we leave it.
      if (!container.contains(current)) break;
    }
    const parent = current.parentElement;
    if (!isMessageSelectionChrome(parent)) total += current.textContent?.length ?? 0;
    current = walker.nextNode();
  }
  return total;
}

function isBefore(a: Node, b: Node): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

/** Concatenates all visible text nodes under `root` in document order. */
export function collectRenderedText(root: HTMLElement): string {
  const doc = root.ownerDocument;
  if (!doc) return root.textContent ?? '';
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = '';
  let current = walker.nextNode();
  while (current) {
    if (!isMessageSelectionChrome(current.parentElement)) text += current.textContent ?? '';
    current = walker.nextNode();
  }
  return text;
}

/**
 * Translates an offset within the rendered text into an offset within the markdown
 * source. Markdown rendering drops syntax characters (`#`, `*`, `` ` ``, list
 * markers) and normalizes some whitespace, so the rendered string is not identical
 * to the source. We align greedily character-by-character: rendered characters
 * always appear in the source in order, so we advance the source cursor to match
 * each consumed rendered character, skipping source-only characters.
 *
 * `align` controls where a boundary lands relative to skipped source-only runs:
 * - `'start'` snaps forward to the next rendered character (so a selection start
 *   excludes leading syntax like `**` or `# `).
 * - `'end'` stays right after the last consumed rendered character (so a selection
 *   end excludes trailing syntax).
 */
export function mapRenderedToSource(source: string, rendered: string, renderedOffset: number, align: 'start' | 'end' = 'start'): number {
  const target = clampInt(renderedOffset, 0, rendered.length);
  let sourceIndex = 0;
  let consumed = 0;
  while (consumed < target && sourceIndex < source.length) {
    const renderedChar = rendered[consumed];
    // Advance source until it matches the current rendered character.
    while (sourceIndex < source.length && !charsMatch(source[sourceIndex], renderedChar)) {
      sourceIndex += 1;
    }
    if (sourceIndex < source.length) {
      sourceIndex += 1;
      consumed += 1;
    }
  }
  // For a start boundary, skip forward over remaining source-only characters so the
  // anchor sits on the next real rendered character rather than inside dropped syntax.
  if (align === 'start' && consumed < rendered.length) {
    const nextRendered = rendered[consumed];
    while (sourceIndex < source.length && !charsMatch(source[sourceIndex], nextRendered)) {
      sourceIndex += 1;
    }
  }
  return clampChar(source, sourceIndex);
}

/** Whitespace-insensitive character comparison used during source alignment. */
function charsMatch(sourceChar: string | undefined, renderedChar: string | undefined): boolean {
  if (sourceChar === undefined || renderedChar === undefined) return false;
  if (sourceChar === renderedChar) return true;
  return /\s/.test(sourceChar) && /\s/.test(renderedChar);
}

/**
 * A precomputed rendered→source mapping produced in a single O(source) pass.
 * `endMap[i]` is the source offset immediately after consuming `i` rendered
 * characters (used for `end`-aligned boundaries — excludes trailing syntax).
 * `startMap[i]` additionally skips forward over source-only syntax so the offset
 * lands on the next real rendered character (used for `start`-aligned boundaries).
 */
export type RenderedSourceMap = { startMap: number[]; endMap: number[] };

/**
 * Precomputes, in a single O(source) pass, the source offset that each rendered
 * offset maps to (both start- and end-aligned). This replaces per-offset
 * {@link mapRenderedToSource} calls (each O(source)) with O(1) array lookups, so
 * callers resolving many offsets against the same rendered/source pair (e.g.
 * highlighting many comments across many text nodes) run in O(source) total instead
 * of O(offsets × source).
 */
export function buildRenderedToSourceMap(source: string, rendered: string): RenderedSourceMap {
  const n = rendered.length;
  const startMap = new Array<number>(n + 1);
  const endMap = new Array<number>(n + 1);
  let sourceIndex = 0;
  for (let consumed = 0; consumed <= n; consumed += 1) {
    endMap[consumed] = clampChar(source, sourceIndex);
    // Start alignment: peek forward past source-only syntax to the next rendered char.
    if (consumed < n) {
      let peek = sourceIndex;
      const nextRendered = rendered[consumed];
      while (peek < source.length && !charsMatch(source[peek], nextRendered)) peek += 1;
      startMap[consumed] = clampChar(source, peek);
      // Advance the real cursor to consume this rendered character.
      sourceIndex = peek;
      if (sourceIndex < source.length) sourceIndex += 1;
    } else {
      startMap[consumed] = clampChar(source, sourceIndex);
    }
  }
  return { startMap, endMap };
}

/** Resolves a rendered offset to a source offset using a precomputed map. */
export function lookupRenderedToSource(map: RenderedSourceMap, renderedOffset: number, align: 'start' | 'end' = 'start'): number {
  const table = align === 'start' ? map.startMap : map.endMap;
  const idx = clampInt(renderedOffset, 0, table.length - 1);
  return table[idx] ?? 0;
}

/**
 * Popover / add-button positioning is shared with the diff model. Re-exported here
 * so message-selection UI does not reach across into the diff module for layout.
 */
export { computeDiffCommentPopoverPosition as computeMessageCommentPopoverPosition, isPrintableCommentKey } from '../ChangesPanel/diffSelectionModel';
