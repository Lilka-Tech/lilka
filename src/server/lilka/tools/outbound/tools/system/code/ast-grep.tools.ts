import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import type { ToolDefinition, ToolExecutionScope } from '@/server/lilka/tools/domain/types/tool.types';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

const AST_GREP_MAX_BUFFER = 10 * 1024 * 1024;
const AST_GREP_TIMEOUT_MS = 60_000;
const MAX_UNTRACKED_SNAPSHOT_FILES = 20;
const MAX_UNTRACKED_SNAPSHOT_BYTES = 256 * 1024;
const MAX_SYNTHETIC_DIFF_LINES = 60;
const SG_NOT_INSTALLED_MESSAGE = 'ast-grep (sg) is not installed. Install it (e.g. "brew install ast-grep") or use grep_search / file_edit_range instead.';

let sgInstalledCached = false;
let sgProbeInFlight: Promise<boolean> | null = null;

function splitDiffLines(content: string): string[] {
  if (content.length === 0) return [];
  const raw = content.split('\n');
  return content.endsWith('\n') ? raw.slice(0, -1) : raw;
}

function findDiffBounds(beforeLines: string[], afterLines: string[]): { prefix: number; suffix: number } {
  const minLen = Math.min(beforeLines.length, afterLines.length);
  let prefix = 0;
  while (prefix < minLen && beforeLines[prefix] === afterLines[prefix]) prefix += 1;

  let suffix = 0;
  while (suffix < minLen - prefix && beforeLines[beforeLines.length - 1 - suffix] === afterLines[afterLines.length - 1 - suffix]) {
    suffix += 1;
  }
  return { prefix, suffix };
}

function buildUnifiedFileDiff(displayPath: string, before: string, after: string): string | null {
  if (before === after) return null;
  const beforeLines = splitDiffLines(before);
  const afterLines = splitDiffLines(after);
  const { prefix, suffix } = findDiffBounds(beforeLines, afterLines);

  const ctxStart = Math.max(0, prefix - 2);
  const beforeChangeEnd = beforeLines.length - suffix;
  const afterChangeEnd = afterLines.length - suffix;
  const ctxEndBefore = Math.min(beforeLines.length, beforeChangeEnd + 2);
  const ctxEndAfter = Math.min(afterLines.length, afterChangeEnd + 2);

  const body = [
    ...beforeLines.slice(ctxStart, prefix).map((line) => ` ${line}`),
    ...beforeLines.slice(prefix, beforeChangeEnd).map((line) => `-${line}`),
    ...afterLines.slice(prefix, afterChangeEnd).map((line) => `+${line}`),
    ...beforeLines.slice(beforeChangeEnd, ctxEndBefore).map((line) => ` ${line}`),
  ];

  const trimmed =
    body.length > MAX_SYNTHETIC_DIFF_LINES
      ? [...body.slice(0, MAX_SYNTHETIC_DIFF_LINES), `... (${body.length - MAX_SYNTHETIC_DIFF_LINES} more diff lines truncated)`]
      : body;

  const hunkHeader = `@@ -${ctxStart + 1},${ctxEndBefore - ctxStart} +${ctxStart + 1},${ctxEndAfter - ctxStart} @@`;
  return [`--- a/${displayPath}`, `+++ b/${displayPath}`, hunkHeader, ...trimmed].join('\n');
}

function displayRelativePath(filePath: string, workspaceRoot?: string): string {
  if (!workspaceRoot) return filePath;
  const rel = relative(workspaceRoot, filePath).replaceAll('\\', '/');
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : filePath;
}

@Injectable()
export class AstGrepToolsProvider {
  constructor(@Optional() private readonly fileValidator?: FileValidationService) {}

  static resetAvailabilityCache(): void {
    sgInstalledCached = false;
    sgProbeInFlight = null;
  }

  private async resolveTarget(userPath: string, scope?: ToolExecutionScope, writable = false): Promise<{ targetPath: string; workspaceRoot?: string }> {
    const workspaceRoot = (await scope?.resolveWorkspaceRoot?.()) ?? scope?.workspacePath ?? undefined;
    if (!workspaceRoot && this.fileValidator) {
      throw new Error('This tool requires an active project workspace');
    }
    const candidate = !workspaceRoot || isAbsolute(userPath) || userPath === '~' || userPath.startsWith('~/') ? userPath : resolve(workspaceRoot, userPath);
    if (this.fileValidator && workspaceRoot) {
      const validated = writable
        ? await this.fileValidator.validateWritablePath(candidate, workspaceRoot)
        : await this.fileValidator.validatePath(candidate, workspaceRoot);
      return { targetPath: validated, workspaceRoot };
    }
    return { targetPath: candidate, workspaceRoot };
  }

  private async probeAstGrep(abortSignal?: AbortSignal): Promise<boolean> {
    try {
      const check = await ExecHelper.execFile('sg', ['--version'], { abortSignal, timeout: 10_000 });
      return check.exitCode === 0;
    } catch {
      return false;
    }
  }

  private async assertAstGrepInstalled(abortSignal?: AbortSignal): Promise<void> {
    if (sgInstalledCached) return;
    if (!sgProbeInFlight) {
      sgProbeInFlight = this.probeAstGrep(abortSignal).finally(() => {
        sgProbeInFlight = null;
      });
    }
    const available = await sgProbeInFlight;
    if (available) {
      sgInstalledCached = true;
      return;
    }
    throw new Error(SG_NOT_INSTALLED_MESSAGE);
  }

  private async runSg(args: string[], workspaceRoot?: string, abortSignal?: AbortSignal) {
    try {
      return await ExecHelper.execFile('sg', args, {
        ...(workspaceRoot ? { cwd: workspaceRoot } : {}),
        maxBuffer: AST_GREP_MAX_BUFFER,
        timeout: AST_GREP_TIMEOUT_MS,
        abortSignal,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
        sgInstalledCached = false;
        throw new Error(SG_NOT_INSTALLED_MESSAGE);
      }
      throw error;
    }
  }

  private isNoMatchExit(result: { exitCode: number | null; stderr: string }): boolean {
    return result.exitCode === 1 && !result.stderr.trim();
  }

  private assertSgEditSucceeded(result: { exitCode: number | null; stderr: string }): boolean {
    const isNoMatch = this.isNoMatchExit(result);
    if (result.exitCode !== 0 && !isNoMatch) {
      throw new Error(`ast-edit apply failed (exit ${result.exitCode ?? 'unknown'}): ${result.stderr.trim() || 'Unknown error'}`);
    }
    return isNoMatch;
  }

  private async runAstGrep(pattern: string, path: string, abortSignal?: AbortSignal, scope?: ToolExecutionScope): Promise<string> {
    await this.assertAstGrepInstalled(abortSignal);
    const { targetPath, workspaceRoot } = await this.resolveTarget(path, scope, false);
    const result = await this.runSg(['run', '--pattern', pattern, '--json', '--', targetPath], workspaceRoot, abortSignal);
    if (result.stdout.trim()) return this.formatOutput(result.stdout);
    if (result.exitCode === 0 || this.isNoMatchExit(result)) return 'No matches found.';
    throw new Error(`ast-grep failed (exit ${result.exitCode ?? 'unknown'}): ${result.stderr.trim() || 'Unknown error'}`);
  }

  private async runAstEditDryRun(pattern: string, replacement: string, targetPath: string, workspaceRoot?: string, abortSignal?: AbortSignal): Promise<string> {
    const result = await this.runSg(['run', '--pattern', pattern, '--rewrite', replacement, '--json', '--', targetPath], workspaceRoot, abortSignal);
    if (result.stdout.trim()) {
      const diffPreview = this.formatEditPreview(result.stdout);
      return `${diffPreview}\n\nReview the preview above. To apply, call again with dryRun: false`;
    }
    if (result.exitCode === 0 || this.isNoMatchExit(result)) {
      return 'No matches found to replace.\n\nReview the preview above. To apply, call again with dryRun: false';
    }
    throw new Error(`ast-edit preview failed (exit ${result.exitCode ?? 'unknown'}): ${result.stderr.trim() || 'Unknown error'}`);
  }

  private async readSmallFile(filePath: string): Promise<string | null> {
    const info = await stat(filePath).catch(() => null);
    if (!info?.isFile() || info.size > MAX_UNTRACKED_SNAPSHOT_BYTES) return null;
    return readFile(filePath, 'utf8').catch(() => null);
  }

  private async capturePreEditSnapshots(targetPath: string, workspaceRoot?: string, abortSignal?: AbortSignal): Promise<Map<string, string>> {
    const snapshots = new Map<string, string>();
    const info = await stat(targetPath).catch(() => null);
    if (!info) return snapshots;
    if (info.isFile()) {
      const content = await this.readSmallFile(targetPath);
      if (content !== null) snapshots.set(targetPath, content);
      return snapshots;
    }
    if (!info.isDirectory()) return snapshots;
    const untracked = await this.listUntrackedFiles(targetPath, workspaceRoot, abortSignal);
    for (const filePath of untracked.slice(0, MAX_UNTRACKED_SNAPSHOT_FILES)) {
      const content = await this.readSmallFile(filePath);
      if (content !== null) snapshots.set(filePath, content);
    }
    return snapshots;
  }

  private async listUntrackedFiles(targetPath: string, workspaceRoot?: string, abortSignal?: AbortSignal): Promise<string[]> {
    try {
      const rawCwd = workspaceRoot ?? targetPath;
      const cwd = await realpath(rawCwd).catch(() => rawCwd);
      const res = await ExecHelper.execFile('git', ['ls-files', '--others', '--exclude-standard', '--', targetPath], {
        cwd,
        abortSignal,
        timeout: 10_000,
      });
      if (res.exitCode !== 0 || !res.stdout.trim()) return [];
      return res.stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((rel) => resolve(cwd, rel));
    } catch {
      return [];
    }
  }

  private async buildSnapshotDiffs(snapshots: Map<string, string>, workspaceRoot?: string): Promise<string | null> {
    const canonicalRoot = workspaceRoot ? await realpath(workspaceRoot).catch(() => workspaceRoot) : undefined;
    const diffs: string[] = [];
    for (const [filePath, before] of snapshots) {
      const after = await readFile(filePath, 'utf8').catch(() => null);
      if (after === null) continue;
      const diff = buildUnifiedFileDiff(displayRelativePath(filePath, canonicalRoot), before, after);
      if (diff) diffs.push(diff);
    }
    return diffs.length > 0 ? diffs.join('\n') : null;
  }

  private async tryGitDiff(targetPath: string, workspaceRoot?: string, abortSignal?: AbortSignal): Promise<string | null> {
    try {
      const diffResult = await ExecHelper.execFile('git', ['diff', '--', targetPath], {
        ...(workspaceRoot ? { cwd: workspaceRoot } : {}),
        abortSignal,
      });
      return diffResult.exitCode === 0 && diffResult.stdout.trim() ? diffResult.stdout : null;
    } catch {
      return null;
    }
  }

  private async runAstEditApply(pattern: string, replacement: string, targetPath: string, workspaceRoot?: string, abortSignal?: AbortSignal): Promise<string> {
    const preSnapshots = await this.capturePreEditSnapshots(targetPath, workspaceRoot, abortSignal);
    const result = await this.runSg(['run', '--pattern', pattern, '--rewrite', replacement, '--update-all', '--', targetPath], workspaceRoot, abortSignal);
    const isNoMatch = this.assertSgEditSucceeded(result);
    const gitDiff = await this.tryGitDiff(targetPath, workspaceRoot, abortSignal);
    if (gitDiff) {
      const targetInfo = await stat(targetPath).catch(() => null);
      if (targetInfo?.isDirectory() && preSnapshots.size > 0) {
        const untrackedDiff = await this.buildSnapshotDiffs(preSnapshots, workspaceRoot);
        if (untrackedDiff) return `${gitDiff.trimEnd()}\n${untrackedDiff}`;
      }
      return gitDiff;
    }
    const snapshotDiff = await this.buildSnapshotDiffs(preSnapshots, workspaceRoot);
    if (snapshotDiff) return snapshotDiff;
    if (result.stdout.trim()) return result.stdout;
    return isNoMatch ? 'No matches found to replace.' : 'Changes applied successfully.';
  }

  build(): Record<string, ToolDefinition> {
    return {
      ast_grep: {
        name: 'ast_grep',
        description: 'Search code using ast-grep (sg) based on structural patterns. Throws an error if sg is missing or execution fails.',
        group: 'code',
        readOnly: true,
        parametersSchema: {
          type: 'object',
          properties: {
            pattern: { type: 'string', description: 'The AST pattern to search for (e.g., "console.log($A)").' },
            path: { type: 'string', description: 'Absolute or workspace-relative path to the directory or file to search.' },
          },
          required: ['pattern', 'path'],
        },
        execute: async ({ pattern, path }: { pattern: string; path: string }, abortSignal?: AbortSignal, scope?: ToolExecutionScope) =>
          this.runAstGrep(pattern, path, abortSignal, scope),
      },

      ast_edit: {
        name: 'ast_edit',
        description: 'Structural refactoring via AST using ast-grep (sg). Throws an error if sg is missing or execution fails.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            pattern: { type: 'string', description: 'The AST pattern to search for.' },
            replacement: { type: 'string', description: 'The replacement string for the matched AST.' },
            path: { type: 'string', description: 'Absolute or workspace-relative path to the file or directory.' },
            dryRun: { type: 'boolean', description: 'If true, returns a diff preview without applying changes.', default: true },
          },
          required: ['pattern', 'replacement', 'path'],
        },
        execute: async (
          { pattern, replacement, path, dryRun }: { pattern: string; replacement: string; path: string; dryRun?: boolean },
          abortSignal?: AbortSignal,
          scope?: ToolExecutionScope,
        ) => {
          await this.assertAstGrepInstalled(abortSignal);
          const isDryRun = dryRun !== false;
          const { targetPath, workspaceRoot } = await this.resolveTarget(path, scope, !isDryRun);
          return isDryRun
            ? this.runAstEditDryRun(pattern, replacement, targetPath, workspaceRoot, abortSignal)
            : this.runAstEditApply(pattern, replacement, targetPath, workspaceRoot, abortSignal);
        },
      },
    };
  }

  private formatOutput(stdout: string): string {
    if (!stdout.trim()) return 'No matches found.';
    const results = this.parseJsonMatches(stdout);
    if (results.length === 0) return 'No matches found.';
    return results
      .map((result) => {
        const filePath = typeof result.file === 'string' && result.file ? result.file : 'Unknown file';
        const startLine = (result.range?.start?.line ?? 0) + 1;
        const text = typeof result.text === 'string' ? result.text : '';
        return `File: ${filePath}:${startLine}\nMatch:\n${text}\n---`;
      })
      .join('\n');
  }

  private formatEditPreview(stdout: string): string {
    if (!stdout.trim()) return 'No matches found to replace.';
    const results = this.parseJsonMatches(stdout);
    if (results.length === 0) return 'No matches found to replace.';
    return results
      .map((result) => {
        const filePath = typeof result.file === 'string' && result.file ? result.file : 'Unknown file';
        const startLine = (result.range?.start?.line ?? 0) + 1;
        const text = typeof result.text === 'string' ? result.text : '';
        const replacement = typeof result.replacement === 'string' ? result.replacement : '';
        return `File: ${filePath}:${startLine}\n- ${text}\n+ ${replacement}\n---`;
      })
      .join('\n');
  }

  private parseJsonMatches(stdout: string): Array<{ file?: string; text?: string; replacement?: string; range?: { start?: { line?: number } } }> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(stdout);
    } catch {
      throw new Error(`Failed to parse ast-grep JSON output. Raw output: ${stdout.substring(0, 500)}`);
    }
    if (!Array.isArray(parsed)) {
      throw new Error(`Unexpected ast-grep JSON output shape. Raw output: ${stdout.substring(0, 500)}`);
    }
    return parsed as Array<{ file?: string; text?: string; replacement?: string; range?: { start?: { line?: number } } }>;
  }
}
