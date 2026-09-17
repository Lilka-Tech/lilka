import { isMessageSelectionChrome, lookupRenderedToSource, type RenderedSourceMap } from './markdownSelectionModel';

const COMMENT_MARKER_ATTR = 'data-message-comment-marker';
const COMMENT_HIGHLIGHT_ATTR = 'data-message-comment-highlight';
const ACTIVE_SELECTION_ATTR = 'data-message-active-selection';

export type TextNodeSpan = {
  node: Text;
  startRendered: number;
  length: number;
  startSource: number;
  endSource: number;
};

export type CollectTextNodeSpansOptions = {
  skipCommentHighlights?: boolean;
  skipActiveSelection?: boolean;
};

/** Walks text nodes once, recording each node's rendered span and source span. */
export function collectTextNodeSpans(
  root: HTMLElement,
  doc: Document,
  map: RenderedSourceMap,
  options: CollectTextNodeSpansOptions = {},
): TextNodeSpan[] {
  const { skipCommentHighlights = false, skipActiveSelection = false } = options;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const spans: TextNodeSpan[] = [];
  let renderedCursor = 0;
  let current = walker.nextNode();
  while (current) {
    const parent = current.parentElement;
    const skip =
      isMessageSelectionChrome(parent) ||
      parent?.closest(`[${COMMENT_MARKER_ATTR}]`) ||
      (skipCommentHighlights && parent?.closest(`[${COMMENT_HIGHLIGHT_ATTR}]`)) ||
      (skipActiveSelection && parent?.closest(`[${ACTIVE_SELECTION_ATTR}]`));
    if (!skip) {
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
