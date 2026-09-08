import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

/**
 * Native surface exposed by the Computer Use addon. Task 2 only declares the
 * load probe; Task 3 (CGEventPostToPid) and Task 4 (AX actuation) extend this
 * interface. All actuation methods are added later; keeping the probe separate
 * means the loader can be exercised on any OS.
 */
export interface ComputerUseNative {
  ping(): string;
  isAvailable(): boolean;

  // --- Task 3: coordinate/keyboard actuation via CGEventPostToPid ---
  // All throw a structured Error when Accessibility permission is missing or an
  // event cannot be created; callers catch and fall back to the global path.

  /** Post a click (down+up, `clickCount` times) to `pid` at a screen coordinate. */
  postClickToPid(pid: number, x: number, y: number, button: string, clickCount: number): void;
  /** Post a bare mouse-move to `pid` (does not warp the global cursor). */
  postMoveToPid(pid: number, x: number, y: number): void;
  /** Post a drag (down at start, drag to end, up) to `pid`. */
  postDragToPid(pid: number, startX: number, startY: number, endX: number, endY: number, button: string): void;
  /** Post a key press (down+up) with modifiers to `pid`. Throws on unmapped keys. */
  postKeyToPid(pid: number, key: string, modifiers: string[]): void;
  /** Type text into `pid` via per-character unicode keyboard events. */
  postTextToPid(pid: number, text: string): void;
  /** Layout-neutral key names accepted by `postKeyToPid` (for coverage tests). */
  mappedKeyNames(): string[];

  // --- Task 4: AX actuation (no coordinate, no pointer movement) ---

  /** Whether this process is a trusted Accessibility client. */
  axIsTrusted(): boolean;
  /**
   * Capture the AX tree of `pid` up to `maxDepth`, retaining each element.
   * Returns JSON: { snapshotId, elements: [{ elementId, role, name?, value?,
   * bounds? }] } (pre-order). Throws when Accessibility is not granted.
   */
  getAxElements(pid: number, maxDepth: number): string;
  /** Fire an AX action (default AXPress) on a retained element. Throws if stale. */
  axPerformAction(snapshotId: number, elementId: number, action: string): void;
  /** Set AXValue of a retained element (fill a field without global typing). */
  axSetValue(snapshotId: number, elementId: number, value: string): void;
  /** Release a snapshot's retained refs (idempotent). */
  releaseSnapshot(snapshotId: number): void;
  /** Number of live retained snapshots (diagnostic). */
  axSnapshotCount(): number;
}

/**
 * Candidate paths for the compiled addon, most-specific first:
 *  1. packaged desktop runtime (extraResources -> runtime/native/…),
 *  2. next to the bundled Bun binary (…/bin -> ../native/…),
 *  3. the source-tree build output (dev / tests).
 * Mirrors `harnessNativeCandidates` so packaging stays consistent.
 */
export function computerUseNativeCandidates(execPath: string, moduleDirectory: string, resourcesPath?: string): string[] {
  return [
    ...(resourcesPath ? [resolve(resourcesPath, 'runtime/native/computer-use.node')] : []),
    resolve(dirname(execPath), '../native/computer-use.node'),
    resolve(moduleDirectory, '../../../../../../../../../output/native/computer-use/computer-use.node'),
  ];
}

// Cached across the process: a null result means "probed and unavailable" so we
// never re-attempt a failing require on every action.
let cached: { native: ComputerUseNative | null } | undefined;

/**
 * Load the native addon, or return `null` when it is missing, fails to load, or
 * reports itself unavailable (non-macOS builds). NEVER throws: a missing addon
 * simply means the harness stays on the global robotjs input path.
 *
 * `overrides` lets tests inject a fake require and candidate list without a real
 * `.node` on disk.
 */
export function loadComputerUseNative(overrides?: {
  execPath?: string;
  moduleDirectory?: string;
  resourcesPath?: string;
  requireFn?: (path: string) => unknown;
  candidates?: string[];
  exists?: (path: string) => boolean;
}): ComputerUseNative | null {
  if (cached && !overrides) return cached.native;

  const exists = overrides?.exists ?? existsSync;
  const candidates =
    overrides?.candidates ??
    computerUseNativeCandidates(
      overrides?.execPath ?? process.execPath,
      overrides?.moduleDirectory ?? __dirname,
      overrides?.resourcesPath ?? (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath,
    );

  const native = resolveNative(candidates, exists, overrides?.requireFn);
  if (!overrides) cached = { native };
  return native;
}

function resolveNative(candidates: string[], exists: (path: string) => boolean, requireFn?: (path: string) => unknown): ComputerUseNative | null {
  const binary = candidates.find(exists);
  if (!binary) return null;
  try {
    const req = requireFn ?? (createRequire(resolve(__dirname, 'loader-anchor.cjs')) as unknown as (path: string) => unknown);
    const mod = req(binary) as Partial<ComputerUseNative> | null;
    if (!mod || typeof mod.isAvailable !== 'function' || typeof mod.ping !== 'function') return null;
    if (!mod.isAvailable()) return null;
    return mod as ComputerUseNative;
  } catch {
    // Load failure (wrong arch, unsigned, missing symbol): degrade silently.
    return null;
  }
}

/** Test-only: clear the process cache so a subsequent load re-probes. */
export function resetComputerUseNativeCacheForTests(): void {
  cached = undefined;
}
