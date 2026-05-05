import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { ExecHelper } from '@server/shared/helpers/exec.helper';
import { PinoLogger } from 'nestjs-pino';

export interface GitStatusEntry {
  path: string;
  originalPath?: string;
  indexStatus: string;
  workStatus: string;
  staged: boolean;
  unstaged: boolean;
  ignored: boolean;
}

export interface GitStatusResult {
  branch: string;
  root: string;
  entries: GitStatusEntry[];
  ignoredPaths: string[];
}

function parseGitPathList(raw: string): string[] {
  return raw
    .split(/\0|\n/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

const GIT_STATUS_MAX_BUFFER = 16 * 1024 * 1024;
const GIT_EXECUTABLE_CANDIDATES = Array.from(
  new Set(
    [process.env.LILKA_GIT_BINARY, process.env.GIT_BINARY, 'git', '/opt/homebrew/bin/git', '/usr/bin/git'].filter((executable): executable is string =>
      Boolean(executable),
    ),
  ),
);

type GitExecOptions = {
  cwd: string;
  maxBuffer?: number;
  timeout: number;
};

async function execGit(args: string[], options: GitExecOptions): Promise<{ stdout: string }> {
  let lastError: unknown;
  for (const executable of GIT_EXECUTABLE_CANDIDATES) {
    try {
      const result = await ExecHelper.execFile(executable, args, options);
      if (result.exitCode !== null && result.exitCode !== 0) {
        throw new Error(`Git exited with code ${result.exitCode}: ${result.stderr || result.stdout}`);
      }
      return { stdout: String(result.stdout) };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

function expandUserHome(inputPath: string): string {
  if (inputPath === '~') return homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) return path.join(homedir(), inputPath.slice(2));
  return inputPath;
}

async function resolveGitCwd(cwd: string): Promise<string> {
  const expanded = path.resolve(expandUserHome(cwd));
  try {
    return await realpath(expanded);
  } catch {
    return expanded;
  }
}

async function resolveWorkspaceRootAlias(inputCwd: string, gitCwd: string, gitRoot: string): Promise<string> {
  const root = gitRoot || gitCwd;
  try {
    const [realCwd, realRoot] = await Promise.all([realpath(gitCwd), realpath(root)]);
    const relativeFromRoot = path.relative(realRoot, realCwd);
    if (relativeFromRoot.startsWith('..') || path.isAbsolute(relativeFromRoot)) return root;
    if (!relativeFromRoot) return inputCwd;
    return relativeFromRoot
      .split(path.sep)
      .filter(Boolean)
      .reduce((current) => path.dirname(current), inputCwd);
  } catch {
    return root;
  }
}

// biome-ignore lint/complexity/noStaticOnlyClass: parser stays class-based to match backend conventions while keeping execute() testable.
export class GitStatusPorcelainParser {
  static parse(raw: string): GitStatusEntry[] {
    if (raw.includes('\0')) return GitStatusPorcelainParser.parseNullTerminated(raw);
    return GitStatusPorcelainParser.parseLineDelimited(raw);
  }

  private static parseNullTerminated(raw: string): GitStatusEntry[] {
    const entries: GitStatusEntry[] = [];
    const tokens = raw.split('\0').filter(Boolean);
    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index];
      if (!token || token.length < 3) continue;
      const indexStatus = token[0] ?? ' ';
      const workStatus = token[1] ?? ' ';
      const path = token.slice(3);
      const originalPath = GitStatusPorcelainParser.isRenameLike(indexStatus, workStatus) ? tokens[index + 1] : undefined;
      if (originalPath) index += 1;
      entries.push(GitStatusPorcelainParser.toEntry(path, indexStatus, workStatus, originalPath));
    }
    return entries;
  }

  private static parseLineDelimited(raw: string): GitStatusEntry[] {
    const entries: GitStatusEntry[] = [];
    const lines = raw.split('\n');
    for (const line of lines) {
      if (line.length < 3) continue;
      const indexStatus = line[0] ?? ' ';
      const workStatus = line[1] ?? ' ';
      let remainder = line.slice(3);
      let originalPath: string | undefined;
      if (GitStatusPorcelainParser.isRenameLike(indexStatus, workStatus) && remainder.includes(' -> ')) {
        const separatorIndex = remainder.lastIndexOf(' -> ');
        originalPath = GitStatusPorcelainParser.unquotePath(remainder.slice(0, separatorIndex));
        remainder = remainder.slice(separatorIndex + 4);
      }
      entries.push(GitStatusPorcelainParser.toEntry(GitStatusPorcelainParser.unquotePath(remainder), indexStatus, workStatus, originalPath));
    }
    return entries;
  }

  private static isRenameLike(indexStatus: string, workStatus: string): boolean {
    return indexStatus === 'R' || indexStatus === 'C' || workStatus === 'R' || workStatus === 'C';
  }

  private static unquotePath(path: string): string {
    if (!path.startsWith('"') || !path.endsWith('"')) return path;
    return path.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\').replace(/\\n/g, '\n').replace(/\\t/g, '\t');
  }

  private static toEntry(path: string, indexStatus: string, workStatus: string, originalPath?: string): GitStatusEntry {
    const ignored = indexStatus === '!' && workStatus === '!';
    const staged = indexStatus !== ' ' && indexStatus !== '?' && indexStatus !== '!';
    const unstaged = workStatus !== ' ' && workStatus !== '!';
    return { path, originalPath, indexStatus, workStatus, staged, unstaged, ignored };
  }
}

@Injectable()
export class GetStatusUseCase {
  constructor(private readonly logger: PinoLogger) {}

  async execute(cwd: string): Promise<GitStatusResult> {
    this.logger.info(`input=${JSON.stringify({ cwd })}`);
    try {
      const gitCwd = await resolveGitCwd(cwd);
      const [statusResult, branchResult, rootResult] = await Promise.all([
        execGit(['status', '--porcelain=v1', '-z'], { cwd: gitCwd, maxBuffer: GIT_STATUS_MAX_BUFFER, timeout: 8000 }).catch(() =>
          execGit(['status', '--porcelain=v1'], { cwd: gitCwd, maxBuffer: GIT_STATUS_MAX_BUFFER, timeout: 8000 }).catch(() => ({
            stdout: '',
          })),
        ),
        execGit(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: gitCwd, timeout: 5000 }).catch(() => ({ stdout: '' })),
        execGit(['rev-parse', '--show-toplevel'], { cwd: gitCwd, timeout: 5000 }).catch(() => ({ stdout: '' })),
      ]);

      const entries = GitStatusPorcelainParser.parse(statusResult.stdout);
      const branch = branchResult.stdout.trim();
      const rawRoot = rootResult.stdout.trim() || gitCwd;
      const ignoredResult = await execGit(['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '--full-name', '-z'], {
        cwd: rawRoot,
        maxBuffer: GIT_STATUS_MAX_BUFFER,
        timeout: 8000,
      }).catch(() => ({
        stdout: '',
      }));
      const root = await resolveWorkspaceRootAlias(cwd, gitCwd, rawRoot);
      const ignoredPaths = parseGitPathList(ignoredResult.stdout);

      this.logger.info(`completed`);
      return { branch, root, entries, ignoredPaths };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      return { branch: '', root: cwd, entries: [], ignoredPaths: [] };
    }
  }
}
