import { homedir } from 'node:os';
import { normalize, relative } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ExecHelper } from '@server/shared/helpers/exec.helper';
import { PinoLogger } from 'nestjs-pino';
import type { SearchResult } from '../dtos/filesystem.dto';
import { FileValidationService } from '../services/file-validation.service';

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

type NodeErrnoLike = {
  code?: string | number;
  killed?: boolean;
  message?: string;
};

function toNodeErrno(error: unknown): NodeErrnoLike | null {
  if (typeof error !== 'object' || error === null) return null;
  return error as NodeErrnoLike;
}

@Injectable()
export class SearchFilesUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
  ) {}

  async execute(dirPath: string, query: string): Promise<SearchResult[]> {
    this.logger.info(`input=${JSON.stringify({ dirPath, query })}`);
    try {
      const validatedPath = this.validateSearchPath(dirPath);

      try {
        const args = this.buildGrepArgs(query, validatedPath);
        const { stdout, exitCode } = await ExecHelper.execFile('grep', args, {
          maxBuffer: 10 * 1024 * 1024,
          timeout: 15000,
        });
        if (exitCode === 1) {
          this.logger.info(`completed`);
          return [];
        }
        if (exitCode !== null && exitCode !== 0) {
          this.logger.info(`completed`);
          return [];
        }
        const results = this.parseGrepOutput(stdout);
        this.logger.info(`completed`);
        return results;
      } catch (error: unknown) {
        const err = toNodeErrno(error);
        if (err?.killed) {
          this.logger.info(`completed`);
          return [];
        }
        this.logger.info(`completed`);
        return [];
      }
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private buildGrepArgs(query: string, searchPath: string): string[] {
    const includeFlags = SEARCH_INCLUDE_EXTENSIONS.map((pattern) => `--include=${pattern}`);
    const excludeFlags = SEARCH_EXCLUDE_DIRS.map((dir) => `--exclude-dir=${dir}`);
    return ['-rn', '-I', ...includeFlags, ...excludeFlags, '-m', String(SEARCH_MAX_RESULTS), '--', query, searchPath];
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
