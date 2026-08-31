import type { ClickOptions, DragOptions, KeyOptions } from '../types';

/**
 * Minimal surface of `@jitsi/robotjs` the harness relies on. Declared here so
 * the input service can be constructed with a mock in tests without pulling in
 * the native addon.
 */
export type RobotLike = {
  moveMouse(x: number, y: number): void;
  mouseClick(button?: string): void;
  mouseToggle(down: 'down' | 'up'): void;
  typeString(text: string): void;
  keyTap(key: string, modifiers?: string[]): void;
};

/**
 * Optional sink for cursor-overlay commands. The input service calls these
 * hooks before performing the real input so the virtual cursor can animate to
 * the target and show a "thinking" state (Task 5 wires the real overlay). Kept
 * optional and side-effect-free-by-default so Task 1 does not change behavior.
 */
export type OverlaySink = {
  animatePathTo?(x: number, y: number): Promise<void> | void;
  setThinking?(thinking: boolean): Promise<void> | void;
};

/**
 * Cross-platform mouse/keyboard input. robotjs already works on macOS and
 * Windows, so a single implementation covers both; the platform-specific
 * behavior (true background vs foreground) is layered on in Task 5 via the
 * overlay sink and mode selection.
 */
export class InputService {
  constructor(
    private readonly robot: RobotLike,
    private readonly overlay: OverlaySink = {},
  ) {}

  async click(options: ClickOptions): Promise<void> {
    const { x, y, button = 'left', clickCount = 1 } = options;
    await this.overlay.animatePathTo?.(x, y);
    this.robot.moveMouse(x, y);
    for (let i = 0; i < clickCount; i++) {
      this.robot.mouseClick(button);
    }
  }

  async move(x: number, y: number): Promise<void> {
    await this.overlay.animatePathTo?.(x, y);
    this.robot.moveMouse(x, y);
  }

  async drag(options: DragOptions): Promise<void> {
    const { startX, startY, endX, endY } = options;
    await this.overlay.animatePathTo?.(startX, startY);
    this.robot.moveMouse(startX, startY);
    this.robot.mouseToggle('down');
    await this.overlay.animatePathTo?.(endX, endY);
    this.robot.moveMouse(endX, endY);
    this.robot.mouseToggle('up');
  }

  type(text: string): void {
    this.robot.typeString(text);
  }

  key(options: KeyOptions): void {
    this.robot.keyTap(options.key, options.modifiers ?? []);
  }
}
