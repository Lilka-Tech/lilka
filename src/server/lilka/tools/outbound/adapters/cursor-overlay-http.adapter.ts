import { readFileSync } from 'node:fs';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CursorOverlayPort, type OverlayPoint, type OverlayState } from '@/server/lilka/tools/domain/contracts/cursor-overlay.port';
import { type OverlayBridgeConfig, overlayBridgeConfigPath } from '@/server/lilka/tools/domain/contracts/overlay-bridge-config';

/**
 * Forwards overlay commands from the NestJS server to the Electron main process
 * over a token-protected loopback HTTP channel. The Electron side (see
 * cursor-overlay-bridge in the electron main) listens on an ephemeral port with
 * a random token and writes {host, port, token} to a runtime file; this adapter
 * reads env first (LILKA_CURSOR_OVERLAY_*) and falls back to that file.
 *
 * Every call is best-effort: when the bridge is not configured or unreachable,
 * commands are silently dropped so cosmetic overlay feedback never breaks an
 * input action.
 */
@Injectable()
export class CursorOverlayHttpAdapter extends CursorOverlayPort {
  constructor(private readonly config: ConfigService) {
    super();
  }

  private resolveConfig(): OverlayBridgeConfig | null {
    const host = this.config.get<string>('LILKA_CURSOR_OVERLAY_HOST') ?? '127.0.0.1';
    const port = Number(this.config.get<number>('LILKA_CURSOR_OVERLAY_PORT') ?? 0);
    const token = this.config.get<string>('LILKA_CURSOR_OVERLAY_TOKEN') ?? '';
    if (port && token) return { host, port, token };

    // Fall back to the runtime file written by the Electron main process.
    try {
      const raw = readFileSync(overlayBridgeConfigPath(), 'utf8');
      const parsed = JSON.parse(raw) as Partial<OverlayBridgeConfig>;
      if (parsed.port && parsed.token) {
        return { host: parsed.host ?? '127.0.0.1', port: parsed.port, token: parsed.token };
      }
    } catch {
      // No runtime file / unreadable: bridge unavailable.
    }
    return null;
  }

  private async send(command: string, cursorId: string, payload: Record<string, unknown> = {}): Promise<void> {
    const cfg = this.resolveConfig();
    if (!cfg) return;
    try {
      await fetch(`http://${cfg.host}:${cfg.port}/overlay`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-lilka-overlay-token': cfg.token,
        },
        body: JSON.stringify({ command, cursorId, ...payload }),
        // Overlay feedback must never hang an input action.
        signal: AbortSignal.timeout(1_000),
      });
    } catch {
      // Best-effort: drop silently.
    }
  }

  show(cursorId = 'default'): Promise<void> {
    return this.send('show', cursorId);
  }

  hide(cursorId = 'default'): Promise<void> {
    return this.send('hide', cursorId);
  }

  moveTo(point: OverlayPoint, cursorId = 'default'): Promise<void> {
    return this.send('moveTo', cursorId, { point });
  }

  animatePath(points: OverlayPoint[], cursorId = 'default'): Promise<void> {
    return this.send('animatePath', cursorId, { points });
  }

  setState(state: OverlayState, cursorId = 'default'): Promise<void> {
    return this.send('state', cursorId, { state });
  }
}
