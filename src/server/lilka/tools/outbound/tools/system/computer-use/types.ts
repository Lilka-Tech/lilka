/**
 * Shared types for the Computer Use harness: perception outputs (screenshots and
 * a normalized accessibility tree) and input contracts. The `AxNode` schema is
 * intentionally OS-agnostic so a macOS AXUIElement tree and a Windows UI
 * Automation tree normalize to the same shape the model reasons over.
 */

export type ScreenshotCapture = {
  type: 'image';
  mimeType: 'image/png';
  data: string;
  displayIndex: number;
  fileName: string;
};

export type AxBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * A normalized accessibility node. Both macOS (AXUIElement) and Windows (UIA)
 * providers map their native hierarchies onto this shape so the model — and the
 * element->coordinate helper — never has to branch on OS.
 */
export type AxNode = {
  /** Normalized role, e.g. "button", "textfield", "link", "group". */
  role: string;
  /** Accessible name / title / label, when present. */
  name?: string;
  /** Current value (text content, toggle state, etc.), when present. */
  value?: string;
  /** Screen-space bounds, when the element exposes a position and size. */
  bounds?: AxBounds;
  /**
   * True when the element is something the agent can meaningfully click/activate
   * (button, link, menu item, checkbox, text field, etc.). Used by the
   * element->coordinate helper to prefer actionable targets.
   */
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

export type MouseButton = 'left' | 'right' | 'middle';

export type ClickOptions = {
  x: number;
  y: number;
  button?: MouseButton;
  clickCount?: number;
};

export type DragOptions = {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
};

export type KeyOptions = {
  key: string;
  modifiers?: string[];
};
