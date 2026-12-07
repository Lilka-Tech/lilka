/** Geometry only: neither function creates or modifies the browser Selection. */
export function historyGlyphClickPoint({ elementRect, textRects, viewport }) {
  const valid = (rect) =>
    rect && ['left', 'top', 'width', 'height'].every((key) => Number.isFinite(rect[key]) && Math.abs(rect[key]) <= 1e7) && rect.width > 0 && rect.height > 0;
  if (
    !valid(elementRect) ||
    !Array.isArray(textRects) ||
    textRects.length < 1 ||
    textRects.length > 64 ||
    !Number.isFinite(viewport?.width) ||
    !Number.isFinite(viewport?.height) ||
    viewport.width <= 0 ||
    viewport.height <= 0
  )
    throw Error('HISTORY_GLYPH_GEOMETRY_INVALID');
  for (const rect of textRects) {
    if (!valid(rect)) throw Error('HISTORY_GLYPH_GEOMETRY_INVALID');
    const left = Math.max(rect.left, elementRect.left, 0),
      right = Math.min(rect.left + rect.width, elementRect.left + elementRect.width, viewport.width);
    const top = Math.max(rect.top, elementRect.top, 0),
      bottom = Math.min(rect.top + rect.height, elementRect.top + elementRect.height, viewport.height);
    if (right - left < 2 || bottom - top < 2) continue;
    const absolute = { x: (left + right) / 2, y: (top + bottom) / 2 };
    return { position: { x: absolute.x - elementRect.left, y: absolute.y - elementRect.top }, absolute, lineCount: textRects.length };
  }
  throw Error('HISTORY_GLYPH_NOT_VISIBLE');
}
/** Executed by locator.evaluate. Uses Range rectangles only to measure text. */
export function measureHistoryGlyph(element, expected) {
  if (typeof expected !== 'string' || expected.length > 256 || element.textContent !== expected || !element.closest('article.lk-agent-response'))
    throw Error('HISTORY_GLYPH_TEXT_SCOPE_INVALID');
  const plain = (rect) => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT),
    textRects = [];
  let node,
    nodes = 0;
  while ((node = walker.nextNode())) {
    if (++nodes > 128) throw Error('HISTORY_GLYPH_TEXT_TOO_COMPLEX');
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (rect.width > 0 && rect.height > 0) textRects.push(plain(rect));
      if (textRects.length > 64) throw Error('HISTORY_GLYPH_TEXT_TOO_COMPLEX');
    }
    range.detach();
  }
  return { elementRect: plain(element.getBoundingClientRect()), textRects, viewport: { width: innerWidth, height: innerHeight }, tag: element.tagName };
}
export function inspectHistorySelection(element, { expected, absolute }) {
  const active = document.activeElement,
    hit = absolute ? document.elementFromPoint(absolute.x, absolute.y) : null,
    selection = window.getSelection();
  return {
    visible: Boolean(element.getClientRects().length),
    exactMessage: element.textContent === expected,
    hitContained: !absolute || Boolean(hit && (hit === element || element.contains(hit))),
    hitTag: hit?.tagName ?? null,
    activeTag: active?.tagName ?? null,
    activeIsSearch: Boolean(active?.matches('input[aria-label="Search complete history"],input[aria-label="Buscar no histórico completo"]')),
    nativeText: (selection?.toString() ?? '').slice(0, 256),
    nativeCollapsed: selection?.isCollapsed ?? true,
    anchorInMessage: Boolean(selection?.anchorNode && element.contains(selection.anchorNode)),
    activeMarkTexts: [...element.closest('article.lk-agent-response').querySelectorAll('[data-message-active-selection]')]
      .slice(0, 16)
      .map((node) => (node.textContent ?? '').slice(0, 256)),
  };
}
export async function doubleClickHistoryGlyph(locator, expected) {
  await locator.scrollIntoViewIfNeeded();
  if (!(await locator.isVisible())) throw Error('HISTORY_GLYPH_NOT_VISIBLE');
  const geometry = await locator.evaluate(measureHistoryGlyph, expected),
    point = historyGlyphClickPoint(geometry);
  const before = await locator.evaluate(inspectHistorySelection, { expected, absolute: point.absolute });
  if (!before.hitContained || !before.exactMessage) {
    const error = Error('HISTORY_GLYPH_HIT_TARGET_MISMATCH');
    error.historySelectionDiagnostic = { geometry, point, before };
    throw error;
  }
  await locator.dblclick({ position: point.position });
  return { geometry, point, before, after: await locator.evaluate(inspectHistorySelection, { expected, absolute: point.absolute }) };
}
