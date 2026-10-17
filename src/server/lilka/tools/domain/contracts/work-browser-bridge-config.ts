import { join } from 'node:path';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';

export type WorkBrowserBridgeConfig = {
  host: string;
  port: number;
  token: string;
};

export function workBrowserBridgeConfigPath(baseDir = resolveLilkaDataDirectory()): string {
  return join(baseDir, 'work-browser-bridge.json');
}
