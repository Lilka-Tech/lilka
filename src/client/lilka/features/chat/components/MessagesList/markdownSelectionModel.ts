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
export const MESSAGE_SELECTION_CHROME_SELECTOR = [
  '[data-message-selection-chrome]',
  '[data-message-selection-stick]',
  '[data-diff-selection-ui="stick"]',
  '[data-streamdown="code-block-header"]',
  '[data-streamdown="code-block-actions"]',
  '[data-streamdown="mermaid-block-actions"]',
  '[data-streamdown="table-wrapper"] > div:first-child',
].join(', ');

export function isMessageSelectionChrome(element: Element | null | undefined): boolean {
  return Boolean(element?.closest(MESSAGE_SELECTION_CHROME_SELECTOR));
}

export type PinnedMessageCommentTarget = { kind: 'main' } | { kind: 'side'; conversationId: string };

export type PinnedMessageComment = {
  id: string;
  anchor: MessageCommentAnchor;
  segmentKey: string;
  ranges?: Array<{ segmentKey: string; startChar: number; endChar: number }>;
  selectedText: string;
  comment: string;
  target?: PinnedMessageCommentTarget;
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
export function resolveSourcePointFromPointer(x: number, y: number, source: string, root: HTMLElement, align: 'start' | 'end'): number | null {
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
export function renderedOffsetOfPoint(root: HTMLElement, node: Node, offset: number, options?: { allowChromeFallback?: boolean }): number | null {
  const doc = root.ownerDocument;
  if (!doc) return null;

  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element;
    // Boundary node: caret before `offset`-th child. When offset is past the end,
    // the boundary is "after all children" — count every text node up through this subtree.
    const boundary = el.childNodes[offset] ?? null;
    return renderedTextBefore(root, doc, boundary, el);
  }

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let total = 0;
  let current = walker.nextNode();
  while (current) {
    const parent = current.parentElement;
    const isChrome = isMessageSelectionChrome(parent);
    if (current === node) {
      if (isChrome) return options?.allowChromeFallback ? total : null;
      return total + clampInt(offset, 0, current.textContent?.length ?? 0);
    }
    if (!isChrome) {
      total += current.textContent?.length ?? 0;
    }
    current = walker.nextNode();
  }
  return null;
}

/**
 * Sum of the lengths of text nodes that occur before `boundary` in document order.
 * When `boundary` is null the caret is after all of `container`'s children, so every
 * text node before or inside `container` (and none after it) is counted.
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
      if (current === boundary || boundary.contains(current) || !isBefore(current, boundary)) break;
    } else {
      // No boundary: include text before `container` and inside `container`, stop once we pass it.
      if (!container.contains(current) && !isBefore(current, container)) break;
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
  return lookupRenderedToSource(buildRenderedToSourceMap(source, rendered), renderedOffset, align);
}

/** Whitespace-insensitive character comparison used during source alignment. */
function charsMatch(sourceChar: string | undefined, renderedChar: string | undefined): boolean {
  if (sourceChar === undefined || renderedChar === undefined) return false;
  if (sourceChar === renderedChar) return true;
  return /\s/.test(sourceChar) && /\s/.test(renderedChar);
}

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = {
  gt: '>',
  lt: '<',
  amp: '&',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  copy: '\u00a9',
  reg: '\u00ae',
  trade: '\u2122',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201c',
  rdquo: '\u201d',
  bull: '\u2022',
  middot: '\u00b7',
  rarr: '\u2192',
  larr: '\u2190',
  times: '\u00d7',
};

type SourceTokenMatch = { sourceStart: number; sourceEnd: number; renderedLen: number };

const SHORT_SKIP_LIMIT = 12;
const MAX_LOOKAHEAD = 512;
const ADJACENT_SEARCH_LIMIT = 64;

function matchSourceTokenAt(source: string, sourcePos: number, rendered: string, renderedPos: number): SourceTokenMatch | null {
  if (sourcePos >= source.length || renderedPos >= rendered.length) return null;
  const sourceChar = source[sourcePos];
  const renderedChar = rendered[renderedPos];

  if (charsMatch(sourceChar, renderedChar)) {
    return { sourceStart: sourcePos, sourceEnd: sourcePos + 1, renderedLen: 1 };
  }

  // HTML entities in markdown source (&gt;, &lt;, &quot;, &mdash;, numeric &#...; / &#x...;).
  if (sourceChar === '&') {
    const semi = source.indexOf(';', sourcePos + 1);
    if (semi > sourcePos + 1 && semi - sourcePos <= 16) {
      const body = source.slice(sourcePos + 1, semi);
      let decoded: string | null = null;
      if (body.startsWith('#x') || body.startsWith('#X')) {
        const code = Number.parseInt(body.slice(2), 16);
        if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) decoded = String.fromCodePoint(code);
      } else if (body.startsWith('#')) {
        const code = Number.parseInt(body.slice(1), 10);
        if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) decoded = String.fromCodePoint(code);
      } else {
        decoded = NAMED_HTML_ENTITIES[body] ?? NAMED_HTML_ENTITIES[body.toLowerCase()] ?? null;
      }
      if (decoded && decoded.length > 0) {
        let allMatch = renderedPos + decoded.length <= rendered.length;
        for (let i = 0; allMatch && i < decoded.length; i += 1) {
          if (!charsMatch(decoded[i], rendered[renderedPos + i])) allMatch = false;
        }
        if (allMatch) {
          return { sourceStart: sourcePos, sourceEnd: semi + 1, renderedLen: decoded.length };
        }
      }
    }
  }

  // Escaped markdown punctuation (\*, \_, \<, \>, \\, etc.).
  if (sourceChar === '\\' && sourcePos + 1 < source.length && charsMatch(source[sourcePos + 1], renderedChar)) {
    return { sourceStart: sourcePos, sourceEnd: sourcePos + 2, renderedLen: 1 };
  }

  // Typographic substitutions produced by markdown / smartypants renderers.
  if (renderedChar === '\u2014' && source.startsWith('---', sourcePos)) {
    return { sourceStart: sourcePos, sourceEnd: sourcePos + 3, renderedLen: 1 };
  }
  if (renderedChar === '\u2013' && source.startsWith('--', sourcePos)) {
    return { sourceStart: sourcePos, sourceEnd: sourcePos + 2, renderedLen: 1 };
  }
  if (renderedChar === '\u2026' && source.startsWith('...', sourcePos)) {
    return { sourceStart: sourcePos, sourceEnd: sourcePos + 3, renderedLen: 1 };
  }
  if ((renderedChar === '\u2018' || renderedChar === '\u2019') && sourceChar === "'") {
    return { sourceStart: sourcePos, sourceEnd: sourcePos + 1, renderedLen: 1 };
  }
  if ((renderedChar === '\u201c' || renderedChar === '\u201d') && sourceChar === '"') {
    return { sourceStart: sourcePos, sourceEnd: sourcePos + 1, renderedLen: 1 };
  }

  return null;
}

/** Confirms that subsequent rendered characters also align right after a lookahead match. */
function confirmLookahead(source: string, afterSourcePos: number, rendered: string, nextRenderedPos: number, maxStepGap: number): boolean {
  const remaining = rendered.length - nextRenderedPos;
  const required = Math.min(3, remaining);
  if (required <= 0) return true;
  let cursor = afterSourcePos;
  let rCursor = nextRenderedPos;
  let matched = 0;
  while (matched < required && rCursor < rendered.length) {
    const limit = Math.min(source.length, cursor + maxStepGap);
    let found: SourceTokenMatch | null = null;
    for (let p = cursor; p <= limit && p < source.length; p += 1) {
      const m = matchSourceTokenAt(source, p, rendered, rCursor);
      if (m) {
        found = m;
        break;
      }
    }
    if (!found) return false;
    cursor = found.sourceEnd;
    rCursor += found.renderedLen;
    matched += 1;
  }
  return true;
}

function findNextSourceMatch(source: string, sourceIndex: number, rendered: string, consumed: number): SourceTokenMatch | null {
  const immediate = matchSourceTokenAt(source, sourceIndex, rendered, consumed);
  if (immediate) return immediate;

  const limit = Math.min(source.length, sourceIndex + MAX_LOOKAHEAD);
  let firstShortCandidate: SourceTokenMatch | null = null;

  for (let peek = sourceIndex + 1; peek < limit; peek += 1) {
    const match = matchSourceTokenAt(source, peek, rendered, consumed);
    if (!match) continue;
    const distance = peek - sourceIndex;
    const nextRenderedPos = consumed + match.renderedLen;

    // A direct adjacent continuation (0-gap next char) confirms we didn't accidentally
    // match a single letter inside skipped fence info strings like ```typescript before `const`.
    const adjacentNext = nextRenderedPos >= rendered.length || Boolean(matchSourceTokenAt(source, match.sourceEnd, rendered, nextRenderedPos));
    if (adjacentNext && (distance <= SHORT_SKIP_LIMIT || confirmLookahead(source, match.sourceEnd, rendered, nextRenderedPos, 8))) {
      return match;
    }

    if (!firstShortCandidate && distance <= SHORT_SKIP_LIMIT) {
      firstShortCandidate = match;
      // Keep scanning briefly in case an adjacent multi-char match exists right after skipped info text.
      continue;
    }

    if (distance > ADJACENT_SEARCH_LIMIT && firstShortCandidate) {
      return firstShortCandidate;
    }

    if (distance > SHORT_SKIP_LIMIT && confirmLookahead(source, match.sourceEnd, rendered, nextRenderedPos, 12)) {
      return match;
    }
  }

  return firstShortCandidate;
}

/**
 * A precomputed rendered→source mapping produced in a single bounded pass.
 * `endMap[i]` is the source offset immediately after consuming `i` rendered
 * characters (used for `end`-aligned boundaries — excludes trailing syntax).
 * `startMap[i]` additionally skips forward over source-only syntax so the offset
 * lands on the next real rendered character (used for `start`-aligned boundaries).
 */
export type RenderedSourceMap = { startMap: number[]; endMap: number[] };

/**
 * Precomputes, in a single bounded pass, the source offset that each rendered
 * offset maps to (both start- and end-aligned). Uses entity/substitution decoding
 * and bounded context-verified lookahead so a single rendered mismatch (HTML
 * entities or formatted markdown glyphs) never shoots `sourceIndex` to EOF.
 */
export function buildRenderedToSourceMap(source: string, rendered: string): RenderedSourceMap {
  const n = rendered.length;
  const startMap = new Array<number>(n + 1);
  const endMap = new Array<number>(n + 1);
  let sourceIndex = 0;
  let consumed = 0;

  while (consumed < n) {
    const clampedCurrent = clampChar(source, sourceIndex);
    endMap[consumed] = clampedCurrent;

    const match = findNextSourceMatch(source, sourceIndex, rendered, consumed);
    if (match) {
      const clampedStart = clampChar(source, match.sourceStart);
      const clampedEnd = clampChar(source, match.sourceEnd);
      startMap[consumed] = clampedStart;
      for (let k = 1; k < match.renderedLen && consumed + k < n; k += 1) {
        endMap[consumed + k] = clampedEnd;
        startMap[consumed + k] = clampedStart;
      }
      sourceIndex = match.sourceEnd;
      consumed += match.renderedLen;
    } else {
      // Unmatched rendered character (e.g. unknown entity or decorative glyph):
      // keep sourceIndex anchored here rather than jumping to EOF so the rest of
      // the message stays aligned and selectable.
      startMap[consumed] = clampedCurrent;
      consumed += 1;
    }
  }

  const finalClamped = clampChar(source, sourceIndex);
  endMap[n] = finalClamped;
  startMap[n] = finalClamped;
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
