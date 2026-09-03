import type { AccessibilityTreeResult, AxNode } from '../types';

/**
 * Platform-specific accessibility tree provider. macOS reads AXUIElement (via
 * AppleScript today), Windows reads UI Automation. Both normalize onto `AxNode`.
 */
export interface AccessibilityProvider {
  /**
   * Return the normalized accessibility tree for `appName` (or the frontmost
   * app when omitted). Must never throw — surface failures as `{ ok: false }`
   * so callers can fall back to a screenshot.
   */
  getTree(appName: string | undefined, maxDepth: number): Promise<AccessibilityTreeResult>;
}

/**
 * Depth-first search for the best actionable element matching a free-text query.
 * Shared across platforms so "click the Save button" resolves to a coordinate
 * the same way regardless of OS. Returns the center point of the matched
 * element's bounds, or null when nothing suitable is found.
 */
export function resolveElementToPoint(tree: AxNode, query: string): { x: number; y: number; node: AxNode } | null {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return null;

  const candidates: Array<{ score: number; node: AxNode }> = [];

  const visit = (node: AxNode): void => {
    const haystack = [node.name, node.value, node.role].filter((v): v is string => typeof v === 'string' && v.length > 0).map((v) => v.toLowerCase());

    if (node.bounds && haystack.length > 0) {
      const exact = haystack.some((h) => h === normalizedQuery);
      const contains = haystack.some((h) => h.includes(normalizedQuery));
      if (exact || contains) {
        // Prefer exact matches, then actionable elements.
        const score = (exact ? 100 : 50) + (node.actionable ? 10 : 0);
        candidates.push({ score, node });
      }
    }

    for (const child of node.children ?? []) visit(child);
  };

  visit(tree);

  if (candidates.length === 0) return null;
  const best = candidates.reduce((a, b) => (b.score > a.score ? b : a));
  const { bounds } = best.node;
  if (!bounds) return null;
  return {
    x: Math.round(bounds.x + bounds.width / 2),
    y: Math.round(bounds.y + bounds.height / 2),
    node: best.node,
  };
}
