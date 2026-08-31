/**
 * Server-side port for driving the virtual cursor overlay that lives in the
 * Electron main process. The Computer Use tools run in the NestJS server
 * (a separate process from Electron), so they cannot create BrowserWindows
 * directly — they emit high-level overlay commands through this port, which an
 * adapter forwards to Electron over a local loopback channel.
 *
 * All methods are best-effort and MUST NOT throw: overlay feedback is cosmetic,
 * so a missing/unreachable Electron process must never break an input action.
 */
export type OverlayState = 'idle' | 'thinking';

export type OverlayPoint = { x: number; y: number };

export abstract class CursorOverlayPort {
  abstract show(): Promise<void>;
  abstract hide(): Promise<void>;
  abstract moveTo(point: OverlayPoint): Promise<void>;
  abstract animatePath(points: OverlayPoint[]): Promise<void>;
  abstract setState(state: OverlayState): Promise<void>;
}
