/**
 * Custom active-selection rendering for agent responses.
 *
 * Native browser selection is unreliable across react-markdown output (no visible
 * highlight, missing drag handles). We mirror the diff comment UX: wrap the
 * selected source range in accent-highlighted marks and render resize sticks at
 * the start/end boundaries.
 */

import type { CSSProperties } from 'react';
import {
  buildRenderedToSourceMap,
  collectRenderedText,
  type MessageCommentAnchor,
  lookupRenderedToSource,
} from './markdownSelectionModel';
import { collectTextNodeSpans } from './messageHighlightSpans';
import type { SegmentBinding, SelectionRange } from './messageSelectionSegments';

const ACTIVE_ATTR = 'data-message-active-selection';
const STICK_ATTR = 'data-message-selection-stick';

const selectedExcerptStyle: CSSProperties = {
  background: 'color-mix(in oklab, var(--lk-accent) 22%, transparent)',
  color: 'var(--lk-fg)',
  borderRadius: 2,
  boxDecorationBreak: 'clone',
};

export type ActiveSelectionOptions = {
  onStartDrag?: () => void;
  onEndDrag?: () => void;
};

function clearActiveMarks(root: HTMLElement): void {
  for (const mark of Array.from(root.querySelectorAll(`[${ACTIVE_ATTR}]`))) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
  }
}

function clearActiveSticks(root: HTMLElement): void {
  for (const stick of Array.from(root.querySelectorAll(`[${STICK_ATTR}]`))) {
    stick.parentNode?.removeChild(stick);
  }
}

/** Removes every active-selection mark/stick previously applied to `root`. */
export function clearActiveSelection(root: HTMLElement): void {
  clearActiveSticks(root);
  clearActiveMarks(root);
}

/** Re-wraps the active highlight marks without recreating resize sticks (used mid-drag). */
export function updateActiveSelectionMarks(root: HTMLElement, source: string, anchor: MessageCommentAnchor): void {
  clearActiveMarks(root);
  applyActiveMarks(root, source, anchor);
}

/** Highlights `anchor` inside `root` and renders resize sticks at both ends. */
export function applyActiveSelection(
  root: HTMLElement,
  source: string,
  anchor: MessageCommentAnchor,
  options: ActiveSelectionOptions = {},
): void {
  const { onStartDrag, onEndDrag } = options;
  clearActiveSelection(root);
  const { firstMark, lastMark } = applyActiveMarks(root, source, anchor);
  const doc = root.ownerDocument;
  if (!doc) return;
  if (firstMark && onStartDrag) appendStick(doc, firstMark, 'start', onStartDrag);
  if (lastMark && onEndDrag) appendStick(doc, lastMark, 'end', onEndDrag);
}

export function applyActiveMarks(
  root: HTMLElement,
  source: string,
  anchor: MessageCommentAnchor,
): { firstMark: HTMLElement | null; lastMark: HTMLElement | null } {
  const doc = root.ownerDocument;
  if (!doc) return { firstMark: null, lastMark: null };

  const rendered = collectRenderedText(root);
  const map = buildRenderedToSourceMap(source, rendered);
  const nodes = collectTextNodeSpans(root, doc, map, { skipActiveSelection: true });

  let firstMark: HTMLElement | null = null;
  let lastMark: HTMLElement | null = null;

  for (const span of nodes) {
    if (span.endSource <= anchor.startChar || span.startSource >= anchor.endChar) continue;
    const localStart = clampLocalOffset(span, anchor.startChar, map);
    const localEnd = clampLocalOffset(span, anchor.endChar, map);
    if (localEnd <= localStart) continue;
    const mark = wrapActiveRange(doc, span.node, localStart, localEnd);
    if (!firstMark) firstMark = mark;
    lastMark = mark;
  }

  return { firstMark, lastMark };
}

function clampLocalOffset(
  span: { node: Text; startRendered: number; length: number; startSource: number; endSource: number },
  anchorSource: number,
  map: ReturnType<typeof buildRenderedToSourceMap>,
): number {
  if (anchorSource <= span.startSource) return 0;
  if (anchorSource >= span.endSource) return span.length;
  for (let local = 0; local <= span.length; local += 1) {
    if (lookupRenderedToSource(map, span.startRendered + local, 'start') >= anchorSource) return local;
  }
  return span.length;
}

function wrapActiveRange(doc: Document, node: Text, start: number, end: number): HTMLElement {
  const range = doc.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const mark = doc.createElement('mark');
  mark.setAttribute(ACTIVE_ATTR, '');
  Object.assign(mark.style, selectedExcerptStyle);
  range.surroundContents(mark);
  return mark;
}

function appendStick(doc: Document, mark: HTMLElement, edge: 'start' | 'end', onDrag: () => void): void {
  const stick = doc.createElement('span');
  stick.setAttribute(STICK_ATTR, '');
  stick.setAttribute('data-diff-selection-ui', 'stick');
  if (edge === 'end') stick.setAttribute('data-selection-anchor', 'end');
  stick.setAttribute('aria-hidden', 'true');
  stick.style.cssText = [
    'position:relative',
    'display:inline-block',
    'width:0',
    'height:1em',
    'vertical-align:text-bottom',
    'cursor:ew-resize',
    'touch-action:none',
    'z-index:3',
  ].join(';');

  const bar = doc.createElement('span');
  bar.style.cssText = [
    'position:absolute',
    'left:-1px',
    'top:-2px',
    'width:2px',
    'height:calc(1em + 4px)',
    'border-radius:999px',
    'background:var(--lk-accent)',
    'box-shadow:0 0 0 1px var(--lk-bg-2)',
  ].join(';');

  const knob = doc.createElement('span');
  knob.style.cssText = [
    'position:absolute',
    'left:-3px',
    edge === 'start' ? 'top:-5px' : 'bottom:-5px',
    edge === 'end' ? 'top:auto' : '',
    'width:6px',
    'height:6px',
    'border-radius:999px',
    'background:var(--lk-accent)',
  ].join(';');

  stick.appendChild(bar);
  stick.appendChild(knob);
  stick.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget instanceof HTMLElement) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    onDrag();
  });
  stick.addEventListener('pointerup', (event) => {
    if (event.currentTarget instanceof HTMLElement && event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  });
  stick.addEventListener('pointercancel', (event) => {
    if (event.currentTarget instanceof HTMLElement && event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  });

  if (edge === 'start') {
    mark.parentNode?.insertBefore(stick, mark);
  } else {
    mark.parentNode?.insertBefore(stick, mark.nextSibling);
  }
}

export function clearActiveSelectionInRoot(root: HTMLElement): void {
  clearActiveSelection(root);
}

export function updateActiveSelectionMarksInSegment(root: HTMLElement, source: string, anchor: MessageCommentAnchor): void {
  clearActiveMarks(root);
  applyActiveMarks(root, source, anchor);
}

export function applyCompositeActiveSelection(
  bindings: SegmentBinding[],
  ranges: SelectionRange[],
  options: ActiveSelectionOptions = {},
): void {
  const { onStartDrag, onEndDrag } = options;
  for (const binding of bindings) clearActiveSelection(binding.element);
  let firstMark: HTMLElement | null = null;
  let lastMark: HTMLElement | null = null;
  for (const range of ranges) {
    const binding = bindings.find((entry) => entry.key === range.segmentKey);
    if (!binding) continue;
    const { firstMark: segmentFirst, lastMark: segmentLast } = applyActiveMarks(binding.element, binding.source, {
      startChar: range.startChar,
      endChar: range.endChar,
    });
    if (!firstMark && segmentFirst) firstMark = segmentFirst;
    if (segmentLast) lastMark = segmentLast;
  }
  const doc = firstMark?.ownerDocument ?? lastMark?.ownerDocument;
  if (!doc) return;
  if (firstMark && onStartDrag) appendStick(doc, firstMark, 'start', onStartDrag);
  if (lastMark && onEndDrag) appendStick(doc, lastMark, 'end', onEndDrag);
}

export function updateCompositeActiveSelectionMarks(bindings: SegmentBinding[], ranges: SelectionRange[]): void {
  for (const binding of bindings) clearActiveMarks(binding.element);
  for (const range of ranges) {
    const binding = bindings.find((entry) => entry.key === range.segmentKey);
    if (!binding) continue;
    applyActiveMarks(binding.element, binding.source, { startChar: range.startChar, endChar: range.endChar });
  }
}

export function clearCompositeActiveSelection(bindings: SegmentBinding[]): void {
  for (const binding of bindings) clearActiveSelection(binding.element);
}
