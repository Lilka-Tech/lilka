import { join } from 'node:path';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';

/**
 * The Electron main process binds the cursor-overlay loopback bridge on an
 * ephemeral port with a random token, so the port/token can't be known ahead of
 * time via static env. Electron writes them to this runtime file; the NestJS
 * server (a separate process) reads it to reach the bridge. Both processes share
 * the same home directory, so the path is derived from it.
 *
 * Kept dependency-free (no Electron `app`) so both the server and tests can
 * import it.
 */
export type OverlayBridgeConfig = {
  host: string;
  port: number;
  token: string;
};

export function overlayBridgeConfigPath(baseDir: string = resolveLilkaDataDirectory()): string {
  return join(baseDir, 'cursor-overlay-bridge.json');
}
