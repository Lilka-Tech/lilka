import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type {
  ExplorationOptionItem,
  ExplorationPack,
  ExplorationRuntimeContext,
  ExplorationToolDefinition,
} from '../../../domain/contracts/exploration-pack.contract';
import { canonicalizeExplorationArgs, normalizeRelativePathArg } from '../../../domain/services/canonical-args';
import { isSecretLikePath } from '../../../domain/services/entity-pool.service';

const execFileAsync = promisify(execFile);

interface ParsedDiffHunk {
  readonly id: string;
  readonly relPath: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly header: string;
  readonly body: string;
}

async function runGitReadOnly(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', [...args], {
    cwd,
    maxBuffer: 6 * 1024 * 1024,
    timeout: 15_000,
  });
  return stdout;
}

function parseUnifiedDiffHunks(diffText: string): ParsedDiffHunk[] {
  const hunks: ParsedDiffHunk[] = [];
  let currentFile = '';
  let currentHunk: { startLine: number; lineCount: number; header: string; lines: string[] } | null = null;

  const flush = () => {
    if (!currentHunk || !currentFile || isSecretLikePath(currentFile)) return;
    const endLine = Math.max(currentHunk.startLine, currentHunk.startLine + Math.max(1, currentHunk.lineCount) - 1);
    const id = `${currentFile}#L${currentHunk.startLine}-${endLine}`;
    hunks.push({
      id,
      relPath: currentFile,
      startLine: currentHunk.startLine,
      endLine,
      header: currentHunk.header,
      body: currentHunk.lines.join('\n'),
    });
    currentHunk = null;
  };

  for (const line of diffText.split('\n')) {
    if (line.startsWith('+++ b/')) {
      flush();
      currentFile = line.slice(6).trim();
      continue;
    }
    const hunkMatch = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@(.*)$/);
    if (hunkMatch) {
      flush();
      currentHunk = {
        startLine: Number(hunkMatch[1]),
        lineCount: hunkMatch[2] ? Number(hunkMatch[2]) : 1,
        header: line,
        lines: [line],
      };
      continue;
    }
    if (currentHunk && currentHunk.lines.length < 160) {
      currentHunk.lines.push(line);
    }
  }
  flush();
  return hunks;
}

@Injectable()
export class GitReviewExplorationPack implements ExplorationPack {
  readonly id = 'git_review';
  readonly domain = 'git_review' as const;
  readonly description = 'Read-only Git diff catalog, hunk inspection, commit history, and structured System 1 code-review triage.';

  constructor(private readonly fileValidator: FileValidationService) {}

  isAvailable(ctx: ExplorationRuntimeContext): boolean {
    return Boolean(ctx.workspaceRoot?.trim());
  }

  async bootstrapCatalogs(ctx: ExplorationRuntimeContext) {
    const root = ctx.workspaceRoot;
    if (!root) return {};
    try {
      await runGitReadOnly(root, ['rev-parse', '--is-inside-work-tree']);
    } catch {
      return { summary: 'not_a_git_repo' };
    }
    const statusOut = await runGitReadOnly(root, ['status', '--porcelain']).catch(() => '');
    const changedPaths = statusOut
      .split('\n')
      .map((line) =>
        line
          .slice(3)
          .trim()
          .replace(/^.* -> /, ''),
      )
      .filter((p) => Boolean(p) && !isSecretLikePath(p));

    return {
      catalogs: {
        git_changed_files: changedPaths.map((p) => ({ key: p, value: p, label: `Modified/untracked: ${p}`, pinned: true })),
      },
      entities: changedPaths.length > 0 ? { path: changedPaths } : undefined,
      summary: `git_dirty_files:${changedPaths.length}`,
    };
  }

  getTools(): readonly ExplorationToolDefinition[] {
    const hunkIndex = new Map<string, ParsedDiffHunk>();

    return [
      {
        id: 'git_diff_catalog',
        pack: this.id,
        domain: this.domain,
        role: 'catalog',
        readOnly: true,
        description: 'Enumerate all changed files and diff hunks for working tree, staged changes, last commit, or branch vs main.',
        parameters: [
          {
            name: 'target',
            prompt: 'Select which Git diff scope to enumerate.',
            required: true,
            source: {
              kind: 'static_enum',
              options: [
                { key: 'working_tree', value: 'working_tree', label: 'Working tree unstaged changes (git diff)' },
                { key: 'staged', value: 'staged', label: 'Staged changes (git diff --cached)' },
                { key: 'head_vs_prev', value: 'head_vs_prev', label: 'Latest commit diff (git diff HEAD~1..HEAD)' },
                { key: 'branch_vs_main', value: 'branch_vs_main', label: 'Current branch vs main (git diff main...HEAD)' },
              ],
            },
          },
        ],
        execute: async (args, ctx) => {
          const root = ctx.workspaceRoot ?? '';
          const target = String(args.target ?? 'working_tree');
          const gitArgs =
            target === 'staged'
              ? ['diff', '--cached', '--unified=3']
              : target === 'head_vs_prev'
                ? ['diff', 'HEAD~1..HEAD', '--unified=3']
                : target === 'branch_vs_main'
                  ? ['diff', 'main...HEAD', '--unified=3']
                  : ['diff', '--unified=3'];

          const diffText = await runGitReadOnly(root, gitArgs).catch(() => '');
          const hunks = parseUnifiedDiffHunks(diffText);
          const hunkOptions: ExplorationOptionItem[] = [];
          const touchedPaths = new Set<string>();

          for (const hunk of hunks) {
            hunkIndex.set(hunk.id, hunk);
            touchedPaths.add(hunk.relPath);
            hunkOptions.push({
              key: hunk.id,
              value: hunk.id,
              label: `${hunk.id} — ${hunk.header.slice(0, 120)}`,
              pinned: true,
            });
          }

          return {
            summary: `Git diff (${target}) enumerated ${hunks.length} hunk(s) across ${touchedPaths.size} file(s)`,
            excerpt: hunks.map((h) => `${h.id} ${h.header}`).join('\n') || '(no diff hunks in selected scope)',
            citations: hunks.slice(0, 15).map((h) => ({
              kind: 'git_hunk',
              ref: h.relPath,
              startLine: h.startLine,
              endLine: h.endLine,
              label: h.header,
            })),
            harvestedEntities: {
              path: [...touchedPaths],
              hunk: hunks.map((h) => h.id),
            },
            catalogUpdates: hunkOptions.length > 0 ? { git_hunks: hunkOptions } : undefined,
          };
        },
      },
      {
        id: 'git_inspect_hunks',
        pack: this.id,
        domain: this.domain,
        role: 'inspect',
        readOnly: true,
        description: 'Inspect one or more enumerated Git diff hunks together with surrounding source lines.',
        parameters: [
          {
            name: 'hunkId',
            prompt: 'Select the diff hunk(s) to inspect closely for correctness, edge cases, or bugs.',
            required: true,
            source: { kind: 'catalog', catalogKey: 'git_hunks' },
            beam: { maxFanOut: 4, minProbability: 0.15 },
          },
          {
            name: 'contextLines',
            prompt: 'Choose how many surrounding file lines to read around the hunk.',
            required: true,
            source: {
              kind: 'discrete_buckets',
              buckets: [
                { label: '10 lines of surrounding context', value: 10 },
                { label: '30 lines of surrounding context', value: 30 },
                { label: '60 lines of surrounding context', value: 60 },
              ],
            },
          },
        ],
        canonicalizeArgs: (args) =>
          canonicalizeExplorationArgs(args, {
            orderedKeys: ['hunkId', 'contextLines'],
            ignoreForSemanticKey: ['contextLines'],
            schemaProperties: { contextLines: { type: 'integer', minimum: 5, maximum: 80 } },
          }),
        execute: async (args, ctx) => {
          const root = ctx.workspaceRoot ?? '';
          const hunkId = String(args.hunkId ?? '');
          const contextLines = Math.min(80, Math.max(5, Number(args.contextLines ?? 20)));
          const hunk = hunkIndex.get(hunkId);
          if (!hunk) {
            return { summary: `Diff hunk "${hunkId}" not found`, excerpt: '(hunk not indexed)' };
          }

          let surrounding = '';
          try {
            const absPath = await this.fileValidator.validatePath(resolve(root, hunk.relPath), root);
            const lines = (await readFile(absPath, 'utf8')).split('\n');
            const start = Math.max(1, hunk.startLine - contextLines);
            const end = Math.min(lines.length, hunk.endLine + contextLines);
            surrounding = lines
              .slice(start - 1, end)
              .map((line, idx) => `${start + idx}: ${line}`)
              .join('\n');
          } catch {
            surrounding = '(file unavailable on disk; showing diff only)';
          }

          const excerpt = `=== DIFF ${hunk.id} ===\n${hunk.body}\n\n=== SURROUNDING CONTEXT ===\n${surrounding}`;
          return {
            summary: `Inspected diff hunk ${hunk.id} with +/-${contextLines} context lines`,
            excerpt: excerpt.slice(0, 12_000),
            citations: [{ kind: 'git_hunk', ref: hunk.relPath, startLine: hunk.startLine, endLine: hunk.endLine }],
          };
        },
      },
      {
        id: 'git_history_and_blame',
        pack: this.id,
        domain: this.domain,
        role: 'probe',
        readOnly: true,
        description: 'Inspect recent commits or change history for a discovered file.',
        parameters: [
          {
            name: 'path',
            prompt: 'Select the file whose commit history should be inspected.',
            required: true,
            source: { kind: 'entity_pool', entityKinds: ['path'], includeCatalogKeys: ['git_changed_files'] },
          },
          {
            name: 'limit',
            prompt: 'Choose how many recent commits to show.',
            required: true,
            source: {
              kind: 'discrete_buckets',
              buckets: [
                { label: '5 recent commits', value: 5 },
                { label: '15 recent commits', value: 15 },
                { label: '30 recent commits', value: 30 },
              ],
            },
          },
        ],
        canonicalizeArgs: (args) =>
          canonicalizeExplorationArgs(args, {
            orderedKeys: ['path', 'limit'],
            ignoreForSemanticKey: ['limit'],
            schemaProperties: { limit: { type: 'integer', minimum: 1, maximum: 30 } },
            normalizeValues: { path: normalizeRelativePathArg },
          }),
        execute: async (args, ctx) => {
          const root = ctx.workspaceRoot ?? '';
          const relPath = String(args.path ?? '');
          if (isSecretLikePath(relPath)) throw new Error(`Access to secret file "${relPath}" is blocked`);
          const limit = Math.min(30, Math.max(1, Number(args.limit ?? 10)));
          const logOut = await runGitReadOnly(root, ['log', `-n`, String(limit), '--pretty=format:%h %ad %an — %s', '--date=short', '--', relPath]).catch(
            () => '',
          );
          const commits = logOut
            .split('\n')
            .map((line) => line.split(' ')[0]?.trim())
            .filter((hash): hash is string => Boolean(hash && /^[0-9a-f]{6,40}$/i.test(hash)));
          return {
            summary: `Git history for ${relPath}: ${commits.length} commit(s)`,
            excerpt: logOut || '(no git history for path)',
            citations: commits.slice(0, 10).map((hash) => ({ kind: 'git_commit', ref: hash, label: relPath })),
            harvestedEntities: commits.length > 0 ? { commit: commits } : undefined,
          };
        },
      },
      {
        id: 'review_triage_evidence',
        pack: this.id,
        domain: this.domain,
        role: 'triage',
        readOnly: true,
        triageEvidence: true,
        description: 'Run calibrated System 1 defect/review classification on collected evidence items to record structured findings.',
        parameters: [
          {
            name: 'evidenceId',
            prompt: 'Select the collected evidence item(s) to classify for potential bugs, security issues, or regressions.',
            required: true,
            source: { kind: 'catalog', catalogKey: '__evidence__' },
            beam: { maxFanOut: 3, minProbability: 0.2 },
          },
        ],
        execute: async () => ({
          summary: 'Triage evaluated by engine',
          excerpt: '',
        }),
      },
    ];
  }
}
