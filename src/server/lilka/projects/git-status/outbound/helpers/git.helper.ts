import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { ExecHelper } from '@server/shared/helpers/exec.helper';
import type { GitStatusEntry } from '../../domain/entities/git-status.entity';

export class GitStatusPorcelainParser {
  static readonly GIT_STATUS_MAX_BUFFER = 16 * 1024 * 1024;

  static parse(raw: string): GitStatusEntry[] {
    if (raw.includes('\0')) return GitStatusPorcelainParser.parseNullTerminated(raw);

    return GitStatusPorcelainParser.parseLineDelimited(raw);
  }

  static execGit(args: string[], options: { cwd: string; maxBuffer?: number; timeout: number }): Promise<{ stdout: string }> {
    return ExecHelper.execFile('git', args, options).then((result) => {
      if (result.exitCode !== null && result.exitCode !== 0) {
        throw new Error(`Git exited with code ${result.exitCode}: ${result.stderr || result.stdout}`);
      }

      return { stdout: String(result.stdout) };
    });
  }

  static parseGitPathList(raw: string): string[] {
    return raw
      .split(/\0|\n/)
      .map((entry) => entry.trim())
      .filter(Boolean);
  }

  static async resolveWorkspaceRootAlias(inputCwd: string, gitCwd: string, gitRoot: string): Promise<string> {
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

  private static parseNullTerminated(raw: string): GitStatusEntry[] {
    const entries: GitStatusEntry[] = [];

    const tokens = raw.split('\0').filter(Boolean);

    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index];

      if (!token || token.length < 3) continue;

      const indexStatus = token[0] ?? ' ';
      const workStatus = token[1] ?? ' ';
      const entryPath = token.slice(3);
      const originalPath = GitStatusPorcelainParser.isRenameLike(indexStatus, workStatus) ? tokens[index + 1] : undefined;

      if (originalPath) index += 1;

      entries.push(GitStatusPorcelainParser.toEntry(entryPath, indexStatus, workStatus, originalPath));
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

  private static unquotePath(entryPath: string): string {
    if (!entryPath.startsWith('"') || !entryPath.endsWith('"')) return entryPath;

    return entryPath.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\').replace(/\\n/g, '\n').replace(/\\t/g, '\t');
  }

  private static toEntry(entryPath: string, indexStatus: string, workStatus: string, originalPath?: string): GitStatusEntry {
    const ignored = indexStatus === '!' && workStatus === '!';
    const staged = indexStatus !== ' ' && indexStatus !== '?' && indexStatus !== '!';
    const unstaged = workStatus !== ' ' && workStatus !== '!';

    return { path: entryPath, originalPath, indexStatus, workStatus, staged, unstaged, ignored };
  }
}
