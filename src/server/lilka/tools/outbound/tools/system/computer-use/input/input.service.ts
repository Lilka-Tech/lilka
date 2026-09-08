import type { ClickOptions, DragOptions, KeyOptions } from '../types';
import { GlobalRobotStrategy, type InputResult, type InputStrategy, type InputTarget, type RobotLike } from './input.strategy';

// Re-export the robotjs surface so existing importers (service.factory, tests)
// keep resolving `RobotLike` from this module after the strategy refactor.
export type { InputResult, InputStrategy, InputTarget, RobotLike };

/**
 * Optional sink for cursor-overlay commands. The input service calls these
 * hooks before performing the real input so the virtual cursor can animate to
 * the target and show a "thinking" state. Kept optional and
 * side-effect-free-by-default so the overlay never blocks or breaks input.
 */
export type OverlaySink = {
  animatePathTo?(x: number, y: number): Promise<void> | void;
  setThinking?(thinking: boolean): Promise<void> | void;
};

/**
 * Cross-platform mouse/keyboard input. Delegates the actual actuation to a
 * pluggable {@link InputStrategy} (global robotjs vs. native targeted macOS) so
 * the tools layer stays agnostic to which backend is active. Before each mouse
 * action it drives the virtual cursor overlay for visual feedback; the overlay
 * animation is best-effort and never affects the input outcome.
 *
 * Backward compatible: a bare {@link RobotLike} may still be passed and is
 * wrapped in a {@link GlobalRobotStrategy}, preserving the previous behavior.
 */
export class InputService {
  private readonly strategy: InputStrategy;

  constructor(
    strategyOrRobot: InputStrategy | RobotLike,
    private readonly overlay: OverlaySink = {},
  ) {
    this.strategy = isInputStrategy(strategyOrRobot) ? strategyOrRobot : new GlobalRobotStrategy(strategyOrRobot);
  }

  async click(options: ClickOptions, target?: InputTarget): Promise<InputResult> {
    await this.overlay.animatePathTo?.(options.x, options.y);
    return this.strategy.click(options, target);
  }

  async move(x: number, y: number, target?: InputTarget): Promise<InputResult> {
    await this.overlay.animatePathTo?.(x, y);
    return this.strategy.move(x, y, target);
  }

  async drag(options: DragOptions, target?: InputTarget): Promise<InputResult> {
    await this.overlay.animatePathTo?.(options.startX, options.startY);
    // The overlay animates to the endpoint too so the drag reads as one gesture.
    await this.overlay.animatePathTo?.(options.endX, options.endY);
    return this.strategy.drag(options, target);
  }

  async type(text: string, target?: InputTarget): Promise<InputResult> {
    return this.strategy.type(text, target);
  }

  async key(options: KeyOptions, target?: InputTarget): Promise<InputResult> {
    return this.strategy.key(options, target);
  }
}

/**
 * Structural check: an InputStrategy exposes async click/move/drag/type/key,
 * whereas a RobotLike exposes moveMouse/mouseClick/etc. `click` is unique to the
 * strategy, so its presence disambiguates.
 */
function isInputStrategy(value: InputStrategy | RobotLike): value is InputStrategy {
  return typeof (value as InputStrategy).click === 'function';
}
