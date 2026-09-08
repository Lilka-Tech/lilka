import type { ComputerUseNative } from '../native/mac-input.loader';
import type { ClickOptions, DragOptions, KeyOptions } from '../types';
import { classifyApp } from './app-detection';
import type { InputResult, InputStrategy, InputTarget } from './input.strategy';

/**
 * Resolves an app name to a PID (or null when it can't be found / no name was
 * given). Injected so the strategy is unit-testable without spawning processes.
 */
export type PidResolver = (appName: string | undefined) => number | null;

/** Structured log hook for strategy decisions and degradations (observability). */
export type StrategyLogger = (event: { action: string; mode: InputResult['mode']; detail?: string }) => void;

/**
 * macOS background input via the native addon, with a safe cascade:
 *
 *   1. AX actuation (`AXPress` / `AXSetValue`) when the caller supplies a
 *      retained element (`snapshotId` + `elementId` from a findElement) — no
 *      coordinate, no pointer movement → `background-ax`.
 *   2. Coordinate/keyboard actuation via `CGEventPostToPid` when a PID resolves
 *      and the app isn't known to drop synthesized per-pid events → `background-cg`.
 *   3. Fallback to the global robotjs strategy for Chromium/Electron/canvas apps
 *      or when any native attempt fails → `foreground-fallback` (pointer moves,
 *      reported distinctly so the degradation is observable).
 *
 * The strategy never throws for actuation failures: it degrades to the fallback
 * and records why. It is only selected on macOS when the addon is available
 * (see service.factory), but it independently guards each native call.
 */
export class TargetedMacStrategy implements InputStrategy {
  constructor(
    private readonly native: ComputerUseNative,
    private readonly fallback: InputStrategy,
    private readonly resolvePid: PidResolver,
    private readonly log: StrategyLogger = () => {},
  ) {}

  async click(options: ClickOptions, target?: InputTarget): Promise<InputResult> {
    // 1. AX path when we have a retained element.
    const ax = this.tryAxPress(target, 'click');
    if (ax) return ax;

    // 2. Coordinate path via CGEventPostToPid.
    const pid = this.backgroundPid(target, 'click');
    if (pid !== null) {
      try {
        this.native.postClickToPid(pid, options.x, options.y, options.button ?? 'left', options.clickCount ?? 1);
        return this.ok('click', 'background-cg');
      } catch (error) {
        return this.degrade('click', () => this.fallback.click(options, target), reason(error));
      }
    }
    // 3. Fallback.
    return this.degrade('click', () => this.fallback.click(options, target), this.fallbackReason(target));
  }

  async move(x: number, y: number, target?: InputTarget): Promise<InputResult> {
    const pid = this.backgroundPid(target, 'move');
    if (pid !== null) {
      try {
        this.native.postMoveToPid(pid, x, y);
        return this.ok('move', 'background-cg');
      } catch (error) {
        return this.degrade('move', () => this.fallback.move(x, y, target), reason(error));
      }
    }
    return this.degrade('move', () => this.fallback.move(x, y, target), this.fallbackReason(target));
  }

  async drag(options: DragOptions, target?: InputTarget): Promise<InputResult> {
    const pid = this.backgroundPid(target, 'drag');
    if (pid !== null) {
      try {
        this.native.postDragToPid(pid, options.startX, options.startY, options.endX, options.endY, 'left');
        return this.ok('drag', 'background-cg');
      } catch (error) {
        return this.degrade('drag', () => this.fallback.drag(options, target), reason(error));
      }
    }
    return this.degrade('drag', () => this.fallback.drag(options, target), this.fallbackReason(target));
  }

  async type(text: string, target?: InputTarget): Promise<InputResult> {
    // If the caller gave a retained text field, set its value directly.
    if (isAxTarget(target)) {
      try {
        this.native.axSetValue(target.snapshotId, target.elementId, text);
        return this.ok('type', 'background-ax');
      } catch (error) {
        // Fall through to keyboard posting / global.
        this.log({ action: 'type', mode: 'background-ax', detail: `axSetValue failed: ${reason(error)}` });
      }
    }
    const pid = this.keyboardPid(target);
    if (pid !== null) {
      try {
        this.native.postTextToPid(pid, text);
        return this.ok('type', 'background-cg');
      } catch (error) {
        return this.degrade('type', () => this.fallback.type(text, target), reason(error));
      }
    }
    return this.degrade('type', () => this.fallback.type(text, target), this.fallbackReason(target));
  }

  async key(options: KeyOptions, target?: InputTarget): Promise<InputResult> {
    const pid = this.keyboardPid(target);
    if (pid !== null) {
      try {
        this.native.postKeyToPid(pid, options.key, options.modifiers ?? []);
        return this.ok('key', 'background-cg');
      } catch (error) {
        return this.degrade('key', () => this.fallback.key(options, target), reason(error));
      }
    }
    return this.degrade('key', () => this.fallback.key(options, target), this.fallbackReason(target));
  }

  // --- helpers ---------------------------------------------------------------

  private tryAxPress(target: InputTarget | undefined, action: string): InputResult | null {
    if (!isAxTarget(target)) return null;
    try {
      this.native.axPerformAction(target.snapshotId, target.elementId, target.axAction ?? 'AXPress');
      return this.ok(action, 'background-ax');
    } catch (error) {
      // Stale ref / non-actionable: log and let the caller try the next tier.
      this.log({ action, mode: 'background-ax', detail: `axPerformAction failed: ${reason(error)}` });
      return null;
    }
  }

  /** PID for the coordinate (CGEvent) path: only when the app is coordinate-safe. */
  private backgroundPid(target: InputTarget | undefined, action: string): number | null {
    const profile = classifyApp(target?.appName);
    if (profile.coordinateUnsafe) {
      this.log({ action, mode: 'foreground-fallback', detail: `coordinate-unsafe app: ${profile.reason}` });
      return null;
    }
    return this.resolvePid(target?.appName);
  }

  /**
   * PID for the keyboard path. Keyboard events via CGEventPostToPid are safe
   * even for Chromium/Electron (macOS has no global keystroke filter), so the
   * coordinate-unsafe heuristic does NOT gate typing — only PID resolution does.
   */
  private keyboardPid(target: InputTarget | undefined): number | null {
    return this.resolvePid(target?.appName);
  }

  private fallbackReason(target: InputTarget | undefined): string {
    const profile = classifyApp(target?.appName);
    if (profile.coordinateUnsafe) return `coordinate-unsafe app: ${profile.reason}`;
    if (!target?.appName) return 'no target app to resolve a PID';
    return 'could not resolve target PID';
  }

  private ok(action: string, mode: InputResult['mode']): InputResult {
    this.log({ action, mode });
    return { mode };
  }

  private async degrade(action: string, run: () => Promise<InputResult>, detail: string): Promise<InputResult> {
    this.log({ action, mode: 'foreground-fallback', detail });
    await run();
    return { mode: 'foreground-fallback', detail };
  }
}

function isAxTarget(target: InputTarget | undefined): target is InputTarget & { snapshotId: number; elementId: number } {
  return typeof target?.snapshotId === 'number' && typeof target?.elementId === 'number';
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
