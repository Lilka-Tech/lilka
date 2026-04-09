import { execFile } from 'node:child_process';
import { mkdir, opendir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, join, normalize, relative } from 'node:path';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { validatePath } from '@/server/modules/shared/common/utils/file.util';

const execFileAsync = promisify(execFile);

export interface DirectoryEntry {
  name: string;
  isDirectory: boolean;
  size: number;
  mtime: string;
}

export interface SearchResult {
  filePath: string;
  line: number;
  content: string;
}

export interface FileStat {
  size: number;
  created: string;
  modified: string;
  accessed: string;
  isDirectory: boolean;
  isFile: boolean;
}

const MIME_MAP: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.zip': 'application/zip',
};

@Injectable()
export class FilesystemService {
  constructor(private readonly eventEmitter: EventEmitter2) {}

  async listDirectory(dirPath: string): Promise<DirectoryEntry[]> {
    const validatedPath = validatePath(dirPath);
    const dir = await opendir(validatedPath);
    const entries: DirectoryEntry[] = [];

    for await (const entry of dir) {
      const fullPath = join(validatedPath, entry.name);
      try {
        const stats = await stat(fullPath);
        entries.push({
          name: entry.name,
          isDirectory: entry.isDirectory(),
          size: stats.size,
          mtime: stats.mtime.toISOString(),
        });
      } catch {
        // Skip entries we can't stat
      }
    }

    entries.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return entries;
  }

  async readFile(filePath: string): Promise<string> {
    const validatedPath = validatePath(filePath);
    return readFile(validatedPath, 'utf-8');
  }

  async readFileBinary(filePath: string): Promise<{ base64: string; mimeType: string }> {
    const validatedPath = validatePath(filePath);
    const ext = extname(validatedPath).toLowerCase();
    const mimeType = MIME_MAP[ext] || 'application/octet-stream';
    const buffer = await readFile(validatedPath);
    return { base64: buffer.toString('base64'), mimeType };
  }

  async getFileStat(filePath: string): Promise<FileStat> {
    const validatedPath = validatePath(filePath);
    const stats = await stat(validatedPath);
    return {
      size: stats.size,
      created: stats.birthtime?.toISOString() || 'N/A',
      modified: stats.mtime.toISOString(),
      accessed: stats.atime.toISOString(),
      isDirectory: stats.isDirectory(),
      isFile: stats.isFile(),
    };
  }

  async writeFile(filePath: string, content: string): Promise<{ success: boolean }> {
    const validatedPath = validatePath(filePath);
    const dir = dirname(validatedPath);
    await mkdir(dir, { recursive: true });
    await writeFile(validatedPath, content, 'utf-8');
    this.eventEmitter.emit('filesystem.updated', { path: validatedPath });
    return { success: true };
  }

  async deleteFile(filePath: string): Promise<{ success: boolean }> {
    const validatedPath = validatePath(filePath);
    const stats = await stat(validatedPath);
    if (stats.isDirectory()) {
      throw new Error('Cannot delete directories with deleteFile. Use a dedicated endpoint.');
    }
    await rm(validatedPath);
    this.eventEmitter.emit('filesystem.deleted', { path: validatedPath });
    return { success: true };
  }

  async moveFile(sourcePath: string, destinationPath: string): Promise<{ success: boolean }> {
    const validatedSource = validatePath(sourcePath);
    const validatedDest = validatePath(destinationPath);
    const destDir = dirname(validatedDest);
    await mkdir(destDir, { recursive: true });
    await rename(validatedSource, validatedDest);
    this.eventEmitter.emit('filesystem.updated', { source: validatedSource, destination: validatedDest });
    return { success: true };
  }

  async searchFiles(dirPath: string, query: string): Promise<SearchResult[]> {
    const validatedPath = this.validateSearchPath(dirPath);
    const MAX_RESULTS = 100;

    try {
      const args = [
        '-rn', '-I', '-Z',
        '--include=*.ts', '--include=*.tsx', '--include=*.js', '--include=*.jsx',
        '--include=*.json', '--include=*.css', '--include=*.html', '--include=*.md',
        '--include=*.yaml', '--include=*.yml', '--include=*.py', '--include=*.go',
        '--include=*.rs', '--include=*.sh', '--include=*.sql', '--include=*.toml',
        '--include=*.env', '--include=*.txt', '--include=*.graphql', '--include=*.prisma',
        '-m', String(MAX_RESULTS),
        '--', query, validatedPath,
      ];

      const { stdout } = await execFileAsync('grep', args, {
        maxBuffer: 10 * 1024 * 1024,
        timeout: 15000,
      });

      const results: SearchResult[] = [];
      for (const line of stdout.split('\n')) {
        if (!line.trim()) continue;

        // With -Z flag, grep outputs: filepath\0lineNum:content
        const nullIndex = line.indexOf('\0');
        if (nullIndex === -1) continue;

        const filePath = line.slice(0, nullIndex);
        const rest = line.slice(nullIndex + 1);
        const colonIndex = rest.indexOf(':');
        if (colonIndex === -1) continue;

        const lineNum = Number.parseInt(rest.slice(0, colonIndex), 10);
        const content = rest.slice(colonIndex + 1).trim();

        if (!Number.isNaN(lineNum)) {
          results.push({ filePath, line: lineNum, content });
        }
      }

      return results;
    } catch (error: any) {
      // grep returns exit code 1 when no matches found — not an error
      if (error.code === 1) return [];
      // Timeout or other errors
      if (error.killed) return [];
      return [];
    }
  }

  private validateSearchPath(dirPath: string): string {
    const validatedPath = validatePath(dirPath);
    const home = homedir();
    const rel = relative(home, normalize(validatedPath));

    // Block paths that escape via '..' after normalization
    if (rel.startsWith('..')) {
      throw new Error(`Search path must be within the home directory`);
    }

    // Require at least 2 levels deep from home (e.g. ~/Projects/myapp, not ~/ or ~/Documents)
    const segments = rel.split('/').filter(Boolean);
    if (segments.length < 2) {
      throw new Error(`Search path must be at least 2 levels deep from the home directory`);
    }

    // Block sensitive directories
    const sensitiveRoots = ['.ssh', '.gnupg', '.aws', '.config', '.env'];
    if (sensitiveRoots.includes(segments[0])) {
      throw new Error(`Search is not allowed in sensitive directory: ${segments[0]}`);
    }

    return validatedPath;
  }
}
