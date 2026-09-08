import type { CursorOverlayPort } from '@/server/lilka/tools/domain/contracts/cursor-overlay.port';
import type { ComputerUsePlatform } from '../platform';
import type { OverlaySink } from './input.service';

/**
 * Input mode for a given platform:
 *  - `background` (macOS): the agent operates apps without stealing the user's
 *    real pointer/foreground where possible; the virtual cursor overlay is the
 *    primary visual signal.
 *  - `foreground` (Windows): the agent takes over the foreground pointer while
 *    it works (matching Codex's documented Windows behavior); the overlay still
 *    shows intent.
 *
 * NOTE: true parallel background cursors (macOS) require posting synthetic
 * events to specific windows via a native addon; robotjs moves the global
 * pointer. Until that native path exists, macOS degrades to a visible move that
 * is announced through the overlay (see plan risks). The mode is surfaced so
 * callers and docs can reason about the current guarantee.
 */
export type InputMode = 'background' | 'foreground';

export function inputModeForPlatform(platform: ComputerUsePlatform): InputMode {
  return platform === 'macos' ? 'background' : 'foreground';
}

/**
 * Bridges the server-side CursorOverlayPort to the InputService's OverlaySink.
 * Before each input the virtual cursor animates to the target and enters the
 * "thinking" state; afterwards it returns to idle. All calls are best-effort
 * (the port never throws), so overlay feedback never blocks real input.
 */
export function createOverlaySink(overlay: CursorOverlayPort, cursorId = 'default'): OverlaySink {
  return {
    animatePathTo: async (x: number, y: number) => {
      await overlay.show(cursorId);
      await overlay.setState('thinking', cursorId);
      await overlay.animatePath([{ x, y }], cursorId);
      await overlay.setState('idle', cursorId);
    },
    setThinking: async (thinking: boolean) => {
      await overlay.setState(thinking ? 'thinking' : 'idle', cursorId);
    },
  };
}
