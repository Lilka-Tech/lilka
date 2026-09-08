import { homedir } from 'node:os';
import path from 'node:path';

export function resolveLilkaDataDirectory(override = process.env.LILKA_DATA_DIR): string {
  if (!override?.trim()) return path.join(homedir(), '.lilka');
  if (!path.isAbsolute(override)) throw new Error('LILKA_DATA_DIR must be an absolute path');
  return path.resolve(override);
}
