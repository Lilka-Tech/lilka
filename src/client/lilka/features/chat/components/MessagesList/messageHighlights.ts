/**
 * Applies persistent highlights for pinned message comments onto a rendered
 * markdown container, without disturbing react-markdown's own DOM structure.
 *
 * Highlights are non-destructive: we wrap the text nodes that fall inside each
 * pinned source range in `<mark data-message-comment-highlight>` spans, and we
 * always clear previously applied marks first so re-application (on comment
 * add/edit/remove or markdown re-render) is idempotent. Because marks only wrap
 * text nodes — never restructuring elements — cross-element ranges (e.g. a
 * selection spanning bold + plain text) are handled by wrapping each contained
 * text-node segment independently.
 */

import {
  buildRenderedToSourceMap,
  collectRenderedText,
  lookupRenderedToSource,
  type PinnedMessageComment,
  type RenderedSourceMap,
} from './markdownSelectionModel';

const HIGHLIGHT_ATTR = 'data-message-comment-highlight';
const MARKER_ATTR = 'data-message-comment-marker';

/** Removes every highlight/marker previously applied to `root`, restoring text nodes. */
export function clearMessageHighlights(root: HTMLElement): void {
  for (const mark of Array.from(root.querySelectorAll(`[${HIGHLIGHT_ATTR}]`))) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
  }
  for (const marker of Array.from(root.querySelectorAll(`[${MARKER_ATTR}]`))) {
    marker.parentNode?.removeChild(marker);
  }
}

/**
 * Highlights every pinned comment's source range in `root`. We precompute a single
 * rendered→source map (one O(source) pass via {@link buildRenderedToSourceMap}), then
 * for each comment walk the rendered text nodes and resolve their source spans with
 * O(1) {@link lookupRenderedToSource} lookups, wrapping the intersecting portion.
 *
 * `onMarkerClick` (optional) appends a clickable marker span right after the last
 * highlighted node of each comment, mirroring the diff's PinnedCommentMarker.
 */
export type MessageHighlightOptions = {
  /** Click handler invoked with the comment id when a marker is activated. */
  onMarkerClick?: (id: string) => void;
  /** Localized accessible label for the marker button (injected to avoid i18n here). */
  markerLabel?: string;
};

export function applyMessageHighlights(root: HTMLElement, source: string, pinned: PinnedMessageComment[], options: MessageHighlightOptions = {}): void {
  const { onMarkerClick, markerLabel } = options;
  clearMessageHighlights(root);
  if (pinned.length === 0) return;
  const doc = root.ownerDocument;
  if (!doc) return;
  const rendered = collectRenderedText(root);
  // Single O(source) pass; every subsequent boundary resolution is an O(1) lookup.
  const map = buildRenderedToSourceMap(source, rendered);

  for (const comment of pinned) {
    // Re-collect spans per comment: wrapTextRange mutates the DOM (splits text
    // nodes), so spans computed for an earlier comment are stale. Collection is
    // O(nodes) and each source-boundary resolution is an O(1) map lookup, so total
    // cost is O(comments × nodes + source) — not the previous O(comments × source²).
    const nodes = collectTextNodeSpans(root, doc, map);
    let lastMark: HTMLElement | null = null;
    for (const span of nodes) {
      // Skip nodes fully outside the comment's source range.
      if (span.endSource <= comment.anchor.startChar || span.startSource >= comment.anchor.endChar) continue;
      const localStart = clampLocalOffset(span, comment.anchor.startChar, map);
      const localEnd = clampLocalOffset(span, comment.anchor.endChar, map);
      if (localEnd <= localStart) continue;
      lastMark = wrapTextRange(doc, span.node, localStart, localEnd);
    }
    if (onMarkerClick && lastMark) {
      appendMarker(doc, lastMark, comment, onMarkerClick, markerLabel);
    }
  }
}

type TextNodeSpan = {
  node: Text;
  /** Rendered offset where this node's text starts. */
  startRendered: number;
  length: number;
  startSource: number;
  endSource: number;
};

/** Walks text nodes once, recording each node's rendered span and source span. */
function collectTextNodeSpans(root: HTMLElement, doc: Document, map: RenderedSourceMap): TextNodeSpan[] {
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const spans: TextNodeSpan[] = [];
  let renderedCursor = 0;
  let current = walker.nextNode();
  while (current) {
    // Skip text already inside our own marker spans.
    if (!current.parentElement?.closest(`[${MARKER_ATTR}]`)) {
      const node = current as Text;
      const length = node.textContent?.length ?? 0;
      const startRendered = renderedCursor;
      renderedCursor += length;
      spans.push({
        node,
        startRendered,
        length,
        startSource: lookupRenderedToSource(map, startRendered, 'start'),
        endSource: lookupRenderedToSource(map, startRendered + length, 'end'),
      });
    }
    current = walker.nextNode();
  }
  return spans;
}

/**
 * Given a node span and a source anchor position, returns the intra-node rendered
 * offset (clamped to the node) that corresponds to the anchor. Resolution is O(1) —
 * a bounded scan over this node's own rendered offsets using the precomputed map.
 */
function clampLocalOffset(span: TextNodeSpan, anchorSource: number, map: RenderedSourceMap): number {
  if (anchorSource <= span.startSource) return 0;
  if (anchorSource >= span.endSource) return span.length;
  // Scan only within this node's rendered offsets (bounded by node length), using
  // O(1) map lookups instead of re-mapping the whole source per offset.
  for (let local = 0; local <= span.length; local += 1) {
    if (lookupRenderedToSource(map, span.startRendered + local, 'start') >= anchorSource) return local;
  }
  return span.length;
}

/** Wraps [start, end) of `node`'s text in an invisible anchor <mark>, returning it.
 * The wrap is only used to anchor the comment balloon; it must NOT visually alter
 * the text (no highlight background), so a commented passage does not look like an
 * active text selection. */
function wrapTextRange(doc: Document, node: Text, start: number, end: number): HTMLElement {
  const range = doc.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const mark = doc.createElement('mark');
  mark.setAttribute(HIGHLIGHT_ATTR, '');
  mark.style.background = 'transparent';
  mark.style.color = 'inherit';
  range.surroundContents(mark);
  return mark;
}

function appendMarker(doc: Document, afterMark: HTMLElement, comment: PinnedMessageComment, onClick: (id: string) => void, markerLabel?: string): void {
  const root = afterMark.closest('[data-message-selection-root]') as HTMLElement | null;
  const host = root ?? (afterMark.parentElement as HTMLElement | null);
  if (!host) return;

  const marker = doc.createElement('button');
  marker.type = 'button';
  marker.setAttribute(MARKER_ATTR, '');
  marker.setAttribute('data-message-comment-id', comment.id);
  marker.setAttribute('data-diff-selection-ui', 'marker');
  marker.setAttribute('aria-label', markerLabel ?? 'Open comment');
  marker.title = comment.comment;

  // Float the balloon at the right edge of the message, vertically aligned with the
  // commented passage — so it sits to the RIGHT of the text instead of over it.
  const hostRect = host.getBoundingClientRect();
  const markRect = afterMark.getBoundingClientRect();
  const top = Math.max(0, markRect.top - hostRect.top + host.scrollTop);

  marker.style.cssText = [
    'position:absolute',
    'right:-2px',
    `top:${top}px`,
    'z-index:3',
    'display:inline-grid',
    'place-items:center',
    'width:18px',
    'height:18px',
    'padding:0',
    'border:1px solid color-mix(in oklab, var(--lk-accent) 45%, var(--lk-border))',
    'border-radius:999px',
    'background:var(--lk-accent)',
    'color:var(--lk-on-accent, white)',
    'box-shadow:var(--lk-sh-2)',
    'cursor:pointer',
  ].join(';');

  // Match the diff balloon icon (lucide MessageSquare / Icon name="Chat").
  marker.innerHTML =
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

  marker.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick(comment.id);
  });
  host.appendChild(marker);
}
