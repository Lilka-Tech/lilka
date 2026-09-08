/**
 * Heuristic for deciding whether an app can be driven in the background via
 * per-pid synthesized events (CGEventPostToPid) or must fall back to the global
 * foreground path.
 *
 * With PUBLIC APIs only (no SkyLight SPI), Chromium/Electron web content and
 * canvas/game engines filter synthesized per-pid events, so a coordinate click
 * would land nowhere. Those apps must degrade to the global robotjs path. AX
 * actuation (AXPress on an addressable element) still works for Electron *chrome*
 * (menu items, toolbar buttons) but not web content, so the strategy only uses
 * this heuristic to gate the COORDINATE (CGEvent) path — AX is attempted first
 * regardless and simply fails over when the element isn't AX-addressable.
 *
 * The lists are lowercase substrings matched against the app name / bundle id,
 * and are intentionally conservative and easily extensible.
 */

/** Apps whose web/canvas content drops synthesized per-pid coordinate events. */
export const COORDINATE_UNSAFE_APP_PATTERNS = [
  // Chromium / Electron family (web content renderer filters synthetic events).
  'chrome',
  'chromium',
  'electron',
  'brave',
  'microsoft edge',
  'msedge',
  'opera',
  'vivaldi',
  'slack',
  'discord',
  'visual studio code',
  'vscode',
  'code',
  'notion',
  'figma',
  'spotify',
  'obsidian',
  'postman',
  // Canvas / game engines (only accept cghidEventTap with a leading mouseMoved).
  'blender',
  'unity',
  'unreal',
  'godot',
  'steam',
];

export type AppActuationProfile = {
  /** True when coordinate (CGEvent) clicks are expected to be dropped. */
  coordinateUnsafe: boolean;
  /** The matched pattern, for logging/observability. */
  reason?: string;
};

/**
 * Classify an app by name/bundle id. `undefined`/empty is treated as safe
 * (frontmost/unknown app) so we still attempt the background path and let the
 * strategy fail over on a real error rather than pre-emptively degrading.
 */
export function classifyApp(appNameOrBundle: string | undefined): AppActuationProfile {
  if (!appNameOrBundle) return { coordinateUnsafe: false };
  const needle = appNameOrBundle.trim().toLowerCase();
  if (!needle) return { coordinateUnsafe: false };
  const match = COORDINATE_UNSAFE_APP_PATTERNS.find((p) => needle.includes(p));
  return match ? { coordinateUnsafe: true, reason: match } : { coordinateUnsafe: false };
}
