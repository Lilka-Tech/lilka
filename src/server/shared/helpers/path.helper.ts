import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

export class PathHelper {
  static expandUserHome(inputPath: string): string {
    if (inputPath === '~') return homedir();
    if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) return path.join(homedir(), inputPath.slice(2));
    return inputPath;
  }

  static async resolveCwd(cwd: string): Promise<string> {
    const expanded = path.resolve(PathHelper.expandUserHome(cwd));
    try {
      return await realpath(expanded);
    } catch {
      return expanded;
    }
  }
}
