import type { AccessibilityTreeResult } from './types';

/**
 * Platform-specific accessibility tree provider. macOS reads AXUIElement,
 * Windows reads UI Automation. Both normalize onto `AxNode`.
 */
export interface AccessibilityProvider {
  /**
   * Return the normalized accessibility tree for `appName` (or the frontmost
   * app when omitted). Must never throw — surface failures as `{ ok: false }`.
   */
  getTree(appName: string | undefined, maxDepth: number): Promise<AccessibilityTreeResult>;
}
