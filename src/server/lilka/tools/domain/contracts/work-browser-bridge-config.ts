import { homedir } from 'node:os';
import { join } from 'node:path';

export type WorkBrowserBridgeConfig = {
  host: string;
  port: number;
  token: string;
};

export function workBrowserBridgeConfigPath(baseDir = join(homedir(), '.lilka')): string {
  return join(baseDir, 'work-browser-bridge.json');
}
