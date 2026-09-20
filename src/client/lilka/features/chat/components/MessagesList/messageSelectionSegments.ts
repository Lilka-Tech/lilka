import {
  buildRenderedToSourceMap,
  collectRenderedText,
  isMessageSelectionChrome,
  lookupRenderedToSource,
  normalizeMessageSelection,
  type RenderedSourceMap,
} from './markdownSelectionModel';

export const SEGMENT_ATTR = 'data-message-selection-segment';

export type SegmentBinding = {
  key: string;
  source: string;
  element: HTMLElement;
};

export type SelectionRange = {
  segmentKey: string;
  startChar: number;
  endChar: number;
};

export type MessageSelectionCapture = {
  ranges: SelectionRange[];
  selectedText: string;
  rect: DOMRect | null;
};

export function listSegmentBindings(root: HTMLElement, sources: ReadonlyMap<string, string>): SegmentBinding[] {
  const bindings: SegmentBinding[] = [];
  for (const element of root.querySelectorAll<HTMLElement>(`[${SEGMENT_ATTR}]`)) {
    if (!root.contains(element)) continue;
    const key = element.getAttribute(SEGMENT_ATTR)?.trim();
    if (!key) continue;
    const source = sources.get(key) ?? '';
    if (!source.trim()) continue;
    bindings.push({ key, source, element });
  }
  return bindings;
}

function renderedOffsetInElement(element: HTMLElement, node: Node, offset: number): number | null {
  const doc = element.ownerDocument;
  if (!doc) return null;
  const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let total = 0;
  let current = walker.nextNode();
  while (current) {
    const parent = current.parentElement;
    if (isMessageSelectionChrome(parent)) {
      current = walker.nextNode();
      continue;
    }
    if (current === node) {
      const length = current.textContent?.length ?? 0;
      return total + Math.max(0, Math.min(offset, length));
    }
    total += current.textContent?.length ?? 0;
    current = walker.nextNode();
  }
  return null;
}

function resolvePoint(
  node: Node,
  offset: number,
  root: HTMLElement,
  bindings: SegmentBinding[],
  align: 'start' | 'end',
): { segmentKey: string; sourceChar: number; index: number } | null {
  const element = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement) as Element | null;
  if (!element || !root.contains(element)) return null;
  const segmentElement = element.closest<HTMLElement>(`[${SEGMENT_ATTR}]`);
  if (!segmentElement || !root.contains(segmentElement)) return null;
  const binding = bindings.find((entry) => entry.element === segmentElement);
  if (!binding) return null;
  const renderedOffset = renderedOffsetInElement(binding.element, node, offset);
  if (renderedOffset === null) return null;
  const rendered = collectRenderedText(binding.element);
  const map = buildRenderedToSourceMap(binding.source, rendered);
  const sourceChar = lookupRenderedToSource(map, renderedOffset, align);
  const index = bindings.findIndex((entry) => entry.element === segmentElement);
  return { segmentKey: binding.key, sourceChar, index };
}

function selectionTextForRange(binding: SegmentBinding, range: SelectionRange): string {
  const start = Math.max(0, Math.min(range.startChar, binding.source.length));
  const end = Math.max(start, Math.min(range.endChar, binding.source.length));
  return binding.source.slice(start, end);
}

export function selectionTextFromRanges(bindings: SegmentBinding[], ranges: SelectionRange[]): string {
  const byKey = new Map(bindings.map((binding) => [binding.key, binding]));
  return ranges
    .map((range) => {
      const binding = byKey.get(range.segmentKey);
      return binding ? selectionTextForRange(binding, range) : '';
    })
    .filter(Boolean)
    .join('\n');
}

export function expandSelectionRanges(
  bindings: SegmentBinding[],
  start: { segmentKey: string; sourceChar: number; index: number },
  end: { segmentKey: string; sourceChar: number; index: number },
): SelectionRange[] {
  const forward = start.index <= end.index;
  const first = forward ? start : end;
  const last = forward ? end : start;
  const lo = Math.min(start.index, end.index);
  const hi = Math.max(start.index, end.index);
  const ranges: SelectionRange[] = [];
  for (let index = lo; index <= hi; index += 1) {
    const binding = bindings[index];
    if (!binding) continue;
    let startChar = 0;
    let endChar = binding.source.length;
    if (index === first.index) startChar = first.sourceChar;
    if (index === last.index) endChar = last.sourceChar;
    const normalized = normalizeMessageSelection(binding.source, startChar, endChar);
    if (!normalized) continue;
    ranges.push({ segmentKey: binding.key, startChar: normalized.startChar, endChar: normalized.endChar });
  }
  return ranges;
}

export function resolveCompositePointFromPointer(
  x: number,
  y: number,
  root: HTMLElement,
  sources: ReadonlyMap<string, string>,
  align: 'start' | 'end',
): { segmentKey: string; sourceChar: number; index: number } | null {
  const doc = root.ownerDocument;
  if (!doc) return null;
  const bindings = listSegmentBindings(root, sources);
  const caretApi = doc as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const yOffsets = [0, -8, 8, -16, 16, -24, 24];
  for (const dy of yOffsets) {
    for (const dx of [0, -8, 8]) {
      const position = caretApi.caretPositionFromPoint?.(x + dx, y + dy);
      const range = position ? null : caretApi.caretRangeFromPoint?.(x + dx, y + dy);
      const point = position
        ? { node: position.offsetNode, offset: position.offset }
        : range
          ? { node: range.startContainer, offset: range.startOffset }
          : null;
      if (!point) continue;
      const resolved = resolvePoint(point.node, point.offset, root, bindings, align);
      if (resolved) return resolved;
    }
  }
  return null;
}

export function captureMessageSelection(root: HTMLElement, range: Range, sources: ReadonlyMap<string, string>): MessageSelectionCapture | null {
  const bindings = listSegmentBindings(root, sources);
  if (bindings.length === 0) return null;
  const start = resolvePoint(range.startContainer, range.startOffset, root, bindings, 'start');
  const end = resolvePoint(range.endContainer, range.endOffset, root, bindings, 'end');
  if (!start || !end) return null;
  const ranges = expandSelectionRanges(bindings, start, end);
  if (ranges.length === 0) return null;
  const selectedText = selectionTextFromRanges(bindings, ranges);
  if (!selectedText.trim()) return null;
  const rects = range.getClientRects();
  const capturedRect = rects[rects.length - 1] ?? range.getBoundingClientRect() ?? null;
  return {
    ranges,
    selectedText,
    rect: capturedRect && (capturedRect.width > 0 || capturedRect.height > 0) ? capturedRect : null,
  };
}

export function filePathForSelection(conversationId: string, messageId: string, ranges: SelectionRange[]): string {
  const base = `message:${conversationId}:${messageId}`;
  if (ranges.length === 1) {
    const key = ranges[0]!.segmentKey;
    return key === 'default' ? base : `${base}:${key}`;
  }
  return base;
}

export function segmentMapForBindings(bindings: SegmentBinding[]): Map<string, { source: string; map: RenderedSourceMap }> {
  const result = new Map<string, { source: string; map: RenderedSourceMap }>();
  for (const binding of bindings) {
    const rendered = collectRenderedText(binding.element);
    result.set(binding.key, { source: binding.source, map: buildRenderedToSourceMap(binding.source, rendered) });
  }
  return result;
}
