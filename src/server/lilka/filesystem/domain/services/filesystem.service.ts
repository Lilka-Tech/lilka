import { execFile } from 'node:child_process';
import { mkdir, opendir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, join, normalize, relative } from 'node:path';
import { promisify } from 'node:util';
import { Injectable, Logger } from '@nestjs/common';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { MimeHelper } from '../helpers/mime.helper';
import { FileValidationService } from './file-validation.service';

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

interface NodeErrnoLike {
  code?: string | number;
  killed?: boolean;
  message?: string;
}

function toNodeErrno(error: unknown): NodeErrnoLike | null {
  if (typeof error !== 'object' || error === null) return null;
  return error as NodeErrnoLike;
}

const SEARCH_MAX_RESULTS = 100;
const SEARCH_INCLUDE_EXTENSIONS = [
  '*.ts',
  '*.tsx',
  '*.js',
  '*.jsx',
  '*.json',
  '*.css',
  '*.html',
  '*.md',
  '*.yaml',
  '*.yml',
  '*.py',
  '*.go',
  '*.rs',
  '*.sh',
  '*.sql',
  '*.toml',
  '*.env',
  '*.txt',
  '*.graphql',
  '*.prisma',
];
const SEARCH_EXCLUDE_DIRS = ['node_modules', '.git', 'dist', '.next', '.turbo', 'coverage'];

const SENSITIVE_PATH_PATTERNS = ['.ssh/id_', '.aws/credentials', '.gnupg'];
const SENSITIVE_DOTDIRS = ['.ssh', '.gnupg', '.aws'];

@Injectable()
export class FilesystemService {
  private readonly logger = new Logger(FilesystemService.name);

  constructor(
    private readonly eventPublisher: EventPublisherContract,
    private readonly fileValidator: FileValidationService,
  ) {}

  async listDirectory(dirPath: string): Promise<DirectoryEntry[]> {
    const validatedPath = this.fileValidator.validatePath(dirPath);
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
      } catch (error: unknown) {
        const err = toNodeErrno(error);
        this.logger.warn(
          `Skipping unstat entry "${entry.name}": ${err?.message ?? 'unknown error'}`,
        );
      }
    }

    entries.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return entries;
  }

  async readFile(filePath: string): Promise<string> {
    const validatedPath = this.fileValidator.validatePath(filePath);
    return readFile(validatedPath, 'utf-8');
  }

  async readFileBinary(filePath: string): Promise<{ base64: string; mimeType: string }> {
    const validatedPath = this.fileValidator.validatePath(filePath);
    const ext = extname(validatedPath).toLowerCase();
    const mimeType = MimeHelper.resolveMimeType(ext);
    const buffer = await readFile(validatedPath);
    return { base64: buffer.toString('base64'), mimeType };
  }

  async getFileStat(filePath: string): Promise<FileStat> {
    const validatedPath = this.fileValidator.validatePath(filePath);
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
    this.logger.log(`Writing file: ${filePath}`);
    const validatedPath = this.fileValidator.validatePath(filePath);
    const dir = dirname(validatedPath);
    await mkdir(dir, { recursive: true });
    await writeFile(validatedPath, content, 'utf-8');
    this.eventPublisher.publish('filesystem.updated', { path: validatedPath });
    return { success: true };
  }

  async deleteFile(filePath: string): Promise<{ success: boolean }> {
    const validatedPath = this.fileValidator.validatePath(filePath);
    const stats = await stat(validatedPath);
    if (stats.isDirectory()) {
      throw new Error('Cannot delete directories with deleteFile. Use a dedicated endpoint.');
    }
    await rm(validatedPath);
    this.eventPublisher.publish('filesystem.deleted', { path: validatedPath });
    return { success: true };
  }

  async moveFile(sourcePath: string, destinationPath: string): Promise<{ success: boolean }> {
    const validatedSource = this.fileValidator.validatePath(sourcePath);
    const validatedDest = this.fileValidator.validatePath(destinationPath);
    const destDir = dirname(validatedDest);
    await mkdir(destDir, { recursive: true });
    await rename(validatedSource, validatedDest);
    this.eventPublisher.publish('filesystem.updated', {
      source: validatedSource,
      destination: validatedDest,
    });
    return { success: true };
  }

  async searchFiles(dirPath: string, query: string): Promise<SearchResult[]> {
    const validatedPath = this.validateSearchPath(dirPath);

    try {
      const args = this.buildGrepArgs(query, validatedPath);
      const { stdout } = await execFileAsync('grep', args, {
        maxBuffer: 10 * 1024 * 1024,
        timeout: 15000,
      });
      return this.parseGrepOutput(stdout);
    } catch (error: unknown) {
      const err = toNodeErrno(error);
      if (err?.code === 1 || err?.code === '1') return [];
      if (err?.killed) return [];
      return [];
    }
  }

  private buildGrepArgs(query: string, searchPath: string): string[] {
    const includeFlags = SEARCH_INCLUDE_EXTENSIONS.map((pattern) => `--include=${pattern}`);
    const excludeFlags = SEARCH_EXCLUDE_DIRS.map((dir) => `--exclude-dir=${dir}`);
    return [
      '-rn',
      '-I',
      ...includeFlags,
      ...excludeFlags,
      '-m',
      String(SEARCH_MAX_RESULTS),
      '--',
      query,
      searchPath,
    ];
  }

  private parseGrepOutput(stdout: string): SearchResult[] {
    const results: SearchResult[] = [];
    const lineRegex = /^(.+?):(\d+):(.*)$/;
    for (const line of stdout.split('\n')) {
      if (!line.trim()) continue;
      const match = lineRegex.exec(line);
      if (!match) continue;
      const lineNum = Number.parseInt(match[2], 10);
      if (Number.isNaN(lineNum)) continue;
      results.push({ filePath: match[1], line: lineNum, content: match[3].trim() });
      if (results.length >= SEARCH_MAX_RESULTS) break;
    }
    return results;
  }

  private validateSearchPath(dirPath: string): string {
    const validatedPath = this.fileValidator.validatePath(dirPath);
    const home = homedir();
    const normalized = normalize(validatedPath);
    const rel = relative(home, normalized);

    if (rel.startsWith('..')) {
      throw new Error('Search path must be within the home directory');
    }

    const segments = rel.split('/').filter(Boolean);
    if (segments.length > 0 && SENSITIVE_DOTDIRS.includes(segments[0])) {
      throw new Error(`Search is not allowed in sensitive directory: ${segments[0]}`);
    }

    for (const pattern of SENSITIVE_PATH_PATTERNS) {
      if (normalized.includes(pattern)) {
        throw new Error(`Search path matches sensitive pattern: ${pattern}`);
      }
    }

    const baseName = segments[segments.length - 1] ?? '';
    if (baseName.startsWith('.env')) {
      throw new Error('Search is not allowed on .env files');
    }

    return validatedPath;
  }
}
