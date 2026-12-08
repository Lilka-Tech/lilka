/**
 * Shared accessibility-tree types used by desktop history capture. The `AxNode`
 * schema is intentionally OS-agnostic so a macOS AXUIElement tree and a Windows
 * UI Automation tree normalize to the same shape.
 */

export type AxBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type AxNode = {
  /** Normalized role, e.g. "button", "textfield", "link", "group". */
  role: string;
  /** Accessible name / title / label, when present. */
  name?: string;
  /** Current value (text content, toggle state, etc.), when present. */
  value?: string;
  /** Screen-space bounds, when the element exposes a position and size. */
  bounds?: AxBounds;
  /** True when the element is something the user can meaningfully activate. */
  actionable: boolean;
  children?: AxNode[];
};

export type AccessibilityTreeResult =
  | { ok: true; source: 'ax'; app: string; tree: AxNode }
  | {
      ok: false;
      source: 'ax';
      app: string;
      error: string;
      errorCode?: 'AX_TIMEOUT' | 'AX_COLLECTION_LIMIT' | 'AX_NO_WINDOW' | 'AX_PROCESS_FAILED';
      durationMs?: number;
      coverageIncomplete?: boolean;
    };
