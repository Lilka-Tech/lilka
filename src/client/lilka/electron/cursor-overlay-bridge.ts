import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { CursorOverlay, OverlayPoint, OverlayState } from './cursor-overlay';

/**
 * Loopback bridge that lets the NestJS server (a separate process) drive the
 * Electron-owned cursor overlay. Listens on 127.0.0.1 with an ephemeral port and
 * a random per-session token; the server receives host/port/token via env vars
 * (LILKA_CURSOR_OVERLAY_*) that the main process writes before spawning it.
 *
 * The command translation (`translateCommand`) is pure and exported so it can be
 * unit-tested without a running socket.
 */

export type OverlayCommandMessage =
  | { command: 'show' }
  | { command: 'hide' }
  | { command: 'moveTo'; point: OverlayPoint }
  | { command: 'animatePath'; points: OverlayPoint[] }
  | { command: 'state'; state: OverlayState };

export type OverlayLike = Pick<CursorOverlay, 'show' | 'hide' | 'moveTo' | 'animatePath' | 'setState'>;

/**
 * Apply a validated command message to the overlay. Returns true when the
 * command was recognized and dispatched, false otherwise.
 */
export function translateCommand(overlay: OverlayLike, message: unknown): boolean {
  if (!message || typeof message !== 'object') return false;
  const msg = message as { command?: string; point?: OverlayPoint; points?: OverlayPoint[]; state?: OverlayState };
  switch (msg.command) {
    case 'show':
      overlay.show();
      return true;
    case 'hide':
      overlay.hide();
      return true;
    case 'moveTo':
      if (!msg.point) return false;
      overlay.moveTo(msg.point);
      return true;
    case 'animatePath':
      if (!Array.isArray(msg.points)) return false;
      overlay.animatePath(msg.points);
      return true;
    case 'state':
      if (msg.state !== 'idle' && msg.state !== 'thinking') return false;
      overlay.setState(msg.state);
      return true;
    default:
      return false;
  }
}

export type StartedBridge = {
  host: string;
  port: number;
  token: string;
  close: () => void;
};

/**
 * Start the loopback bridge. Resolves with the bound host/port/token so the
 * caller can hand them to the server process via env vars.
 */
export function startCursorOverlayBridge(overlay: OverlayLike, host = '127.0.0.1'): Promise<StartedBridge> {
  const token = randomBytes(24).toString('hex');

  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST' || req.url !== '/overlay') {
      res.writeHead(404).end();
      return;
    }
    if (req.headers['x-lilka-overlay-token'] !== token) {
      res.writeHead(401).end();
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      // Overlay payloads are tiny; guard against abuse.
      if (body.length > 64_000) req.destroy();
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        const ok = translateCommand(overlay, parsed);
        res.writeHead(ok ? 200 : 400).end();
      } catch {
        res.writeHead(400).end();
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    // Port 0 => OS assigns an ephemeral port.
    server.listen(0, host, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({
        host,
        port,
        token,
        close: () => server.close(),
      });
    });
  });
}
