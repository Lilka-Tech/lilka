import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { relative, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

export const ALLOWED_BASE_PATHS: readonly string[] = ['/', process.cwd(), homedir()];
const MAX_PATH_LENGTH = 4096;
const DENYLISTED_SEGMENTS: readonly string[] = ['.ssh', '.aws', '.gnupg', '.gitconfig'];

@Injectable()
export class FileValidationService {
  constructor(private readonly logger: PinoLogger) {}

  validatePath(userPath: string): string {
    this.logger.debug({ userPathLength: userPath?.length ?? 0 }, 'Validating path');
    if (!userPath || userPath.length > MAX_PATH_LENGTH) {
      throw new Error('Invalid path');
    }

    const expandedPath = userPath.startsWith('~') ? userPath.replace('~', homedir()) : userPath;
    const lexicallyResolved = resolve(expandedPath);
    // realpathSync follows symlinks; if the target doesn't exist yet, fall back
    // to the lexically-resolved path (still validated against the allow-list).
    let resolved: string;
    try {
      resolved = realpathSync(lexicallyResolved);
    } catch {
      resolved = lexicallyResolved;
    }
    const isAllowed = ALLOWED_BASE_PATHS.some((basePath) => {
      try {
        const rel = relative(basePath, resolved);
        return rel === '' || (!rel.startsWith('..') && !resolve(rel).startsWith('..'));
      } catch {
        return false;
      }
    });

    if (!isAllowed) {
      throw new Error(`Access to path "${userPath}" is not allowed`);
    }

    const segments = resolved.split('/').filter(Boolean);
    if (segments.some((s) => DENYLISTED_SEGMENTS.includes(s))) {
      throw new Error(`Access to path "${userPath}" is denied (sensitive directory)`);
    }

    return resolved;
  }

  formatDirEntry(entry: { name: string; isDirectory: boolean; size?: number; mtime?: Date }): string {
    this.logger.debug({ name: entry.name, isDirectory: entry.isDirectory }, 'Formatting directory entry');
    const type = entry.isDirectory ? 'd' : '-';
    const permissions = entry.isDirectory ? 'rwxr-xr-x' : 'rw-r--r--';
    const size = entry.size?.toString().padStart(10) || '0'.repeat(10);
    const date = entry.mtime?.toISOString().split('T')[0] || new Date().toISOString().split('T')[0];
    return `${type}${permissions} 1 user group ${size} ${date} ${entry.name}`;
  }

  handleFileError(error: unknown): never {
    this.logger.debug({ hasError: error !== undefined && error !== null }, 'Handling file error');
    const message = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(message);
  }
}
