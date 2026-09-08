import type { ClickOptions, DragOptions, KeyOptions } from '../types';

/**
 * Effective input mode reported back to callers (and surfaced in tool output so
 * the model and support can reason about what actually happened):
 *
 *  - `foreground-global`: input synthesized on the global HID stream via
 *    `@jitsi/robotjs`. The user's physical pointer moves; only one such action
 *    can run at a time. Used on Windows and as the universal fallback.
 *  - `background-ax`: input delivered by invoking a target's accessibility
 *    action (AXPress / AXSetValue) directly, without a coordinate and without
 *    moving the pointer. macOS only, requires the native addon.
 *  - `background-cg`: input posted to a specific PID via CGEventPostToPid,
 *    without warping the global cursor. macOS only, requires the native addon.
 *  - `foreground-fallback`: the targeted (macOS) strategy attempted a background
 *    path but had to degrade to the global path (e.g. Chromium/Electron/canvas
 *    apps that drop synthesized per-pid events, or a failed AX/CG attempt). The
 *    pointer moves; reported distinctly so the degradation is observable.
 */
export type InputMode = 'foreground-global' | 'background-ax' | 'background-cg' | 'foreground-fallback';

/**
 * Result of an input action: the mode actually used to perform it. Optional
 * `detail` carries a short human-readable reason for degradation, purely for
 * logging/observability.
 */
export type InputResult = {
  mode: InputMode;
  detail?: string;
};

/**
 * Optional target metadata a caller can attach to an action so a targeted
 * strategy can prefer accessibility actuation over coordinate/global input.
 *
 *  - `appName` lets the strategy detect the owning app (for the
 *    Chromium/Electron/canvas degradation heuristic) and resolve its PID.
 *  - `elementId` / `snapshotId` reference a retained accessibility element
 *    (from a prior `getAxElements` snapshot) so the strategy can fire an AX
 *    action directly instead of clicking a coordinate.
 *  - `axAction` overrides the default AX action (defaults to `AXPress`).
 *
 * The global strategy ignores all of these; they are additive and never
 * required, so existing callers keep working unchanged.
 */
export type InputTarget = {
  appName?: string;
  elementId?: number;
  snapshotId?: number;
  axAction?: string;
};

/**
 * Pluggable input backend. `InputService` delegates every action to a strategy
 * so the harness can pick `global` (robotjs, cross-platform fallback) or
 * `targeted-macos` (native PID/AX actuation) per platform/capability without the
 * tools layer knowing which one is active.
 *
 * Every method is async and returns the `InputMode` it used, so degradation is
 * always observable. Strategies MUST NOT move the pointer for background modes;
 * only `foreground-global` / `foreground-fallback` may.
 */
export interface InputStrategy {
  click(options: ClickOptions, target?: InputTarget): Promise<InputResult>;
  move(x: number, y: number, target?: InputTarget): Promise<InputResult>;
  drag(options: DragOptions, target?: InputTarget): Promise<InputResult>;
  type(text: string, target?: InputTarget): Promise<InputResult>;
  key(options: KeyOptions, target?: InputTarget): Promise<InputResult>;
}

/**
 * Minimal surface of `@jitsi/robotjs` the global strategy relies on. Declared
 * here so the strategy can be constructed with a mock in tests without pulling
 * in the native addon.
 */
export type RobotLike = {
  moveMouse(x: number, y: number): void;
  mouseClick(button?: string): void;
  mouseToggle(down: 'down' | 'up'): void;
  typeString(text: string): void;
  keyTap(key: string, modifiers?: string[]): void;
};

/**
 * The original robotjs-backed input path, now behind the `InputStrategy`
 * interface. Synthesizes global HID events (moves the physical pointer). Used on
 * Windows and as the universal fallback on every platform. Reports
 * `foreground-global` for every action.
 */
export class GlobalRobotStrategy implements InputStrategy {
  constructor(private readonly robot: RobotLike) {}

  async click(options: ClickOptions): Promise<InputResult> {
    const { x, y, button = 'left', clickCount = 1 } = options;
    this.robot.moveMouse(x, y);
    for (let i = 0; i < clickCount; i++) {
      this.robot.mouseClick(button);
    }
    return { mode: 'foreground-global' };
  }

  async move(x: number, y: number): Promise<InputResult> {
    this.robot.moveMouse(x, y);
    return { mode: 'foreground-global' };
  }

  async drag(options: DragOptions): Promise<InputResult> {
    const { startX, startY, endX, endY } = options;
    this.robot.moveMouse(startX, startY);
    this.robot.mouseToggle('down');
    this.robot.moveMouse(endX, endY);
    this.robot.mouseToggle('up');
    return { mode: 'foreground-global' };
  }

  async type(text: string): Promise<InputResult> {
    this.robot.typeString(text);
    return { mode: 'foreground-global' };
  }

  async key(options: KeyOptions): Promise<InputResult> {
    this.robot.keyTap(options.key, options.modifiers ?? []);
    return { mode: 'foreground-global' };
  }
}
