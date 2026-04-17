import { homedir } from 'node:os';
import { relative, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

const ALLOWED_BASE_PATHS = [process.cwd(), homedir()];
const MAX_PATH_LENGTH = 4096;

@Injectable()
export class FileValidationService {
  constructor(private readonly logger: PinoLogger) {}

  validatePath(userPath: string): string {
    this.logger.debug({ userPathLength: userPath?.length ?? 0 }, 'Validating path');
    if (!userPath || userPath.length > MAX_PATH_LENGTH) {
      throw new Error('Invalid path');
    }

    const expandedPath = userPath.startsWith('~') ? userPath.replace('~', homedir()) : userPath;
    const resolved = resolve(expandedPath);
    const isAllowed = ALLOWED_BASE_PATHS.some((basePath) => {
      try {
        return relative(basePath, resolved).startsWith('..') === false;
      } catch {
        return false;
      }
    });

    if (!isAllowed) {
      throw new Error(`Access to path "${userPath}" is not allowed`);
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
