import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { ToolDefinition, ToolExecutionScope } from '@server/lilka/tools/domain/types/tool.types';
import type ts from 'typescript';
import { FileSearchContract } from '@/server/lilka/filesystem/domain/contracts/file-search.contract';
import { LspContract } from '@/server/lilka/lsp/domain/contracts/lsp.contract';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { type ExecFileError, ExecFileErrorCode } from '@/server/shared/types/exec-file.type';

const loadTypeScript = lazyModule(async () => (await import('typescript')).default);
const GREP_LINE_RE = /^(.+?):(\d+):(.*)$/;
const GREP_CONTEXT_RE = /^(.+?)-(\d+)-(.*)$/;
const GREP_COUNT_RE = /^(.+?):(\d+)$/;

const DEFAULT_GREP_MAX_RESULTS = 50;
const MAX_GREP_MAX_RESULTS = 500;
const MAX_GREP_LINE_CHARS = 300;
const MAX_GREP_CONTEXT_LINES = 10;
const GREP_MAX_BUFFER = 10 * 1024 * 1024;
const GREP_FIXED_STRINGS_HINT = '[Note: invalid regex pattern auto-retried as literal text; for filename globs use file_find({ pattern }) or pass glob]';
const EDIT_CONTEXT_LINES = 3;
const MAX_EDIT_SNIPPET_LINES = 20;

type GrepMode = 'content' | 'files_only' | 'count';

type GrepSearchInput = {
  query: string;
  dirPath?: string;
  path?: string;
  includeIgnored?: boolean;
  maxResults?: number;
  glob?: string;
  contextLines?: number;
  mode?: GrepMode;
};

type GrepOptions = {
  includeIgnored: boolean;
  maxResults: number;
  glob?: string;
  contextLines: number;
  mode: GrepMode;
};

function splitContentLines(text: string): string[] {
  if (text.length === 0) return [];
  const raw = text.split('\n');
  return text.endsWith('\n') ? raw.slice(0, -1) : raw;
}

function formatNumberedLines(lines: string[], startLine: number, endLine: number): string {
  const out: string[] = [];
  for (let lineNo = startLine; lineNo <= endLine; lineNo += 1) {
    out.push(`${lineNo}| ${lines[lineNo - 1] ?? ''}`);
  }
  return out.join('\n');
}

function validateEditLineRange(startLine: number, endLine: number, totalLines: number): void {
  const validStart = Number.isInteger(startLine) && startLine >= 1 && startLine <= totalLines;
  const validEnd = Number.isInteger(endLine) && endLine >= startLine;
  if (!validStart || !validEnd) {
    throw new Error(
      `Invalid line range: startLine=${startLine}, endLine=${endLine} (file has ${totalLines} lines; startLine and endLine must be finite positive integers with 1 <= startLine <= endLine).`,
    );
  }
}

function assertExpectedFirstLine(lines: string[], startLine: number, path: string, expectedFirstLine?: string): void {
  if (expectedFirstLine === undefined) return;
  const actual = lines[startLine - 1] ?? '';
  if (actual.trim() === expectedFirstLine.trim()) return;
  const winStart = Math.max(1, startLine - 2);
  const winEnd = Math.min(lines.length, startLine + 2);
  const snippet = formatNumberedLines(lines, winStart, winEnd);
  throw new Error(
    `expectedFirstLine mismatch at line ${startLine} in ${path}. Expected ${JSON.stringify(expectedFirstLine.trim())}, found ${JSON.stringify(actual.trim())}.\nActual lines around line ${startLine}:\n${snippet}`,
  );
}

function buildEditRangeSnippet(newText: string, startLine: number, insertedLines: number): string {
  const lines = splitContentLines(newText);
  if (lines.length === 0) return '(file is now empty)';
  const winStart = Math.max(1, startLine - EDIT_CONTEXT_LINES);
  const editEnd = insertedLines === 0 ? startLine - 1 : startLine + insertedLines - 1;
  const winEnd = Math.min(lines.length, Math.max(startLine, editEnd) + EDIT_CONTEXT_LINES);
  const count = winEnd - winStart + 1;
  if (count <= MAX_EDIT_SNIPPET_LINES) {
    return formatNumberedLines(lines, winStart, winEnd);
  }
  const headEnd = winStart + 7;
  const tailStart = winEnd - 7;
  const omitted = tailStart - headEnd - 1;
  return [formatNumberedLines(lines, winStart, headEnd), `... (${omitted} more lines)`, formatNumberedLines(lines, tailStart, winEnd)].join('\n');
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined || value === null) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function parseGrepMode(raw?: string): GrepMode {
  if (raw === undefined || raw === 'content') return 'content';
  if (raw === 'files_only' || raw === 'count') return raw;
  throw new Error(`Invalid grep_search mode "${raw}". Expected "content", "files_only", or "count".`);
}

function normalizeGrepOptions(input: GrepSearchInput): GrepOptions {
  const mode = parseGrepMode(input.mode);
  const glob = typeof input.glob === 'string' && input.glob.trim() ? input.glob.trim() : undefined;
  return {
    includeIgnored: input.includeIgnored === true,
    maxResults: clampInt(input.maxResults, DEFAULT_GREP_MAX_RESULTS, 1, MAX_GREP_MAX_RESULTS),
    glob,
    contextLines: mode === 'content' ? clampInt(input.contextLines, 0, 0, MAX_GREP_CONTEXT_LINES) : 0,
    mode,
  };
}

function truncateGrepText(text: string): string {
  if (text.length <= MAX_GREP_LINE_CHARS) return text;
  return `${text.slice(0, MAX_GREP_LINE_CHARS)}... [truncated, ${text.length} chars]`;
}

function buildRgArgs(query: string, searchPath: string, opts: GrepOptions, fixedStrings = false): string[] {
  const args = ['--color', 'never', '--no-heading', '--with-filename', '--hidden', '--glob', '!.git', '--glob', '!node_modules'];
  args.push(opts.includeIgnored ? '--no-ignore' : '--no-require-git');
  if (fixedStrings) args.push('--fixed-strings');
  if (opts.glob) args.push('--glob', opts.glob);
  if (opts.mode === 'files_only') {
    args.push('--files-with-matches');
  } else if (opts.mode === 'count') {
    args.push('--count');
  } else {
    args.push('-n');
    if (opts.contextLines > 0) args.push('-C', String(opts.contextLines));
  }
  args.push('-e', query, searchPath);
  return args;
}

function isRgRegexParseError(exitCode: number | null, stderr: string): boolean {
  return exitCode === 2 && /regex parse error/i.test(stderr);
}

function assertRgExitOk(exitCode: number | null, stderr: string): void {
  if (exitCode !== 0 && exitCode !== 1 && stderr.trim()) {
    throw new Error(`grep_search failed: ${stderr.trim()}`);
  }
}

function buildGrepFallbackArgs(query: string, searchPath: string, opts: GrepOptions): string[] {
  const args = ['-r', '-I', '-E', '-H', '--exclude-dir=.git', '--exclude-dir=node_modules'];
  if (opts.glob) args.push(`--include=${opts.glob}`);
  if (opts.mode === 'files_only') {
    args.push('-l');
  } else if (opts.mode === 'count') {
    args.push('-c');
  } else {
    args.push('-n');
    if (opts.contextLines > 0) args.push('-C', String(opts.contextLines));
  }
  args.push('--', query, searchPath);
  return args;
}

function truncationFooter(shown: number, total: number, unit: string, bufferTruncated: boolean): string {
  const totalLabel = bufferTruncated ? `${total}+` : String(total);
  return `... (truncated: showing ${shown} of ${totalLabel} ${unit}; narrow your query, path, glob, or adjust maxResults up to ${MAX_GREP_MAX_RESULTS})`;
}

function formatFilesOnlyStdout(stdout: string, maxResults: number, bufferTruncated: boolean): string {
  const files = stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (files.length === 0) return 'No results found.';
  if (files.length <= maxResults && !bufferTruncated) return files.join('\n');
  const shown = files.slice(0, maxResults);
  return `${shown.join('\n')}\n${truncationFooter(shown.length, files.length, 'matching files', bufferTruncated)}`;
}

function formatCountStdout(stdout: string, maxResults: number, bufferTruncated: boolean): string {
  const entries: string[] = [];
  for (const line of stdout.split('\n')) {
    const match = GREP_COUNT_RE.exec(line.trim());
    if (!match) continue;
    const count = Number.parseInt(match[2], 10);
    if (Number.isNaN(count) || count <= 0) continue;
    entries.push(`${match[1]}: ${count}`);
  }
  if (entries.length === 0) return 'No results found.';
  if (entries.length <= maxResults && !bufferTruncated) return entries.join('\n');
  const shown = entries.slice(0, maxResults);
  return `${shown.join('\n')}\n${truncationFooter(shown.length, entries.length, 'matching files', bufferTruncated)}`;
}

function formatContentNoContext(stdout: string, maxResults: number, bufferTruncated: boolean): string {
  const formatted: string[] = [];
  let totalMatches = 0;
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue;
    const match = GREP_LINE_RE.exec(line);
    if (!match) continue;
    const lineNumber = Number.parseInt(match[2], 10);
    if (Number.isNaN(lineNumber)) continue;
    totalMatches += 1;
    if (formatted.length < maxResults) {
      formatted.push(`${match[1]}:${lineNumber}: ${truncateGrepText(match[3].trim())}`);
    }
  }
  if (totalMatches === 0) return 'No results found.';
  if (totalMatches > maxResults || bufferTruncated) {
    formatted.push(truncationFooter(formatted.length, totalMatches, 'matches', bufferTruncated));
  }
  return formatted.join('\n');
}

type ContextFormatterState = {
  output: string[];
  pendingContext: string[];
  emittedMatches: number;
  totalMatches: number;
  trailingLeft: number;
  needsSeparator: boolean;
};

function handleContextLine(state: ContextFormatterState, line: string, maxResults: number, contextLines: number): void {
  const match = GREP_CONTEXT_RE.exec(line);
  if (!match) return;
  const formatted = `${match[1]}-${match[2]}- ${truncateGrepText(match[3].trim())}`;
  if (state.trailingLeft > 0) {
    state.output.push(formatted);
    state.trailingLeft -= 1;
    return;
  }
  if (state.emittedMatches < maxResults) {
    state.pendingContext.push(formatted);
    if (state.pendingContext.length > contextLines) state.pendingContext.shift();
  }
}

function handleMatchLine(state: ContextFormatterState, match: RegExpExecArray, maxResults: number, contextLines: number): void {
  state.totalMatches += 1;
  if (state.emittedMatches >= maxResults) {
    state.pendingContext.length = 0;
    state.trailingLeft = 0;
    return;
  }
  if (state.needsSeparator && state.output.length > 0) {
    state.output.push('--');
    state.needsSeparator = false;
  }
  if (state.pendingContext.length > 0) {
    state.output.push(...state.pendingContext);
    state.pendingContext.length = 0;
  }
  state.output.push(`${match[1]}:${match[2]}: ${truncateGrepText(match[3].trim())}`);
  state.emittedMatches += 1;
  state.trailingLeft = contextLines;
}

function formatContentWithContext(stdout: string, maxResults: number, contextLines: number, bufferTruncated: boolean): string {
  const state: ContextFormatterState = {
    output: [],
    pendingContext: [],
    emittedMatches: 0,
    totalMatches: 0,
    trailingLeft: 0,
    needsSeparator: false,
  };
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue;
    if (line === '--') {
      state.pendingContext.length = 0;
      state.trailingLeft = 0;
      state.needsSeparator = true;
      continue;
    }
    const match = GREP_LINE_RE.exec(line);
    if (match) {
      handleMatchLine(state, match, maxResults, contextLines);
    } else {
      handleContextLine(state, line, maxResults, contextLines);
    }
  }
  if (state.totalMatches === 0) return 'No results found.';
  if (state.totalMatches > maxResults || bufferTruncated) {
    state.output.push(truncationFooter(state.emittedMatches, state.totalMatches, 'matches', bufferTruncated));
  }
  return state.output.join('\n');
}

function formatGrepOutput(stdout: string, opts: GrepOptions, bufferTruncated: boolean): string {
  if (opts.mode === 'files_only') return formatFilesOnlyStdout(stdout, opts.maxResults, bufferTruncated);
  if (opts.mode === 'count') return formatCountStdout(stdout, opts.maxResults, bufferTruncated);
  if (opts.contextLines > 0) return formatContentWithContext(stdout, opts.maxResults, opts.contextLines, bufferTruncated);
  return formatContentNoContext(stdout, opts.maxResults, bufferTruncated);
}

@Injectable()
export class CodeToolsProvider {
  constructor(
    private readonly fileValidator: FileValidationService,
    readonly _fileSearch: FileSearchContract,
    readonly _lsp: LspContract,
  ) {}

  private async resolveWorkspaceInput(userPath: string, scope?: ToolExecutionScope): Promise<{ targetPath: string; workspaceRoot?: string }> {
    const workspaceRoot = (await scope?.resolveWorkspaceRoot?.()) ?? scope?.workspacePath ?? undefined;
    if (!workspaceRoot || isAbsolute(userPath) || userPath === '~' || userPath.startsWith('~/')) {
      return { targetPath: userPath, workspaceRoot };
    }
    return { targetPath: resolve(workspaceRoot, userPath), workspaceRoot };
  }

  private async executeSearchBinary(
    command: 'rg' | 'grep',
    args: string[],
    abortSignal?: AbortSignal,
  ): Promise<{ stdout: string; stderr: string; exitCode: number | null; bufferTruncated: boolean }> {
    try {
      const result = await ExecHelper.execFile(command, args, { abortSignal, maxBuffer: GREP_MAX_BUFFER });
      return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode, bufferTruncated: false };
    } catch (error) {
      const execErr = error as ExecFileError;
      if (execErr?.code === ExecFileErrorCode.MaxBuffer) {
        return { stdout: execErr.stdout ?? '', stderr: execErr.stderr ?? '', exitCode: 0, bufferTruncated: true };
      }
      throw error;
    }
  }

  private async runRgSearch(query: string, searchPath: string, opts: GrepOptions, abortSignal?: AbortSignal): Promise<string> {
    const primary = await this.executeSearchBinary('rg', buildRgArgs(query, searchPath, opts), abortSignal);
    if (isRgRegexParseError(primary.exitCode, primary.stderr)) {
      const retried = await this.executeSearchBinary('rg', buildRgArgs(query, searchPath, opts, true), abortSignal);
      assertRgExitOk(retried.exitCode, retried.stderr);
      return `${GREP_FIXED_STRINGS_HINT}\n${formatGrepOutput(retried.stdout, opts, retried.bufferTruncated)}`;
    }
    assertRgExitOk(primary.exitCode, primary.stderr);
    return formatGrepOutput(primary.stdout, opts, primary.bufferTruncated);
  }

  private async runGrepSearch(query: string, searchPath: string, opts: GrepOptions, abortSignal?: AbortSignal): Promise<string> {
    try {
      return await this.runRgSearch(query, searchPath, opts, abortSignal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
      const { stdout, bufferTruncated } = await this.executeSearchBinary('grep', buildGrepFallbackArgs(query, searchPath, opts), abortSignal);
      return formatGrepOutput(stdout, opts, bufferTruncated);
    }
  }

  build(): Record<string, ToolDefinition> {
    return {
      extract_symbols: {
        name: 'extract_symbols',
        description: 'Extract symbols (classes, interfaces, functions, variables) from a TypeScript/JavaScript file using AST.',
        group: 'code',
        readOnly: true,
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the file.' },
          },
          required: ['path'],
        },
        execute: async ({ path }: { path: string }, _abortSignal?: AbortSignal, scope?: ToolExecutionScope) => {
          const ts = await loadTypeScript();
          const { targetPath, workspaceRoot } = await this.resolveWorkspaceInput(path, scope);
          const validatedPath = await this.fileValidator.validatePath(targetPath, workspaceRoot);
          const sourceText = await readFile(validatedPath, 'utf8');
          const sourceFile = ts.createSourceFile(validatedPath, sourceText, ts.ScriptTarget.Latest, true);

          const symbols: string[] = [];

          function visit(node: ts.Node) {
            if (ts.isClassDeclaration(node) && node.name) {
              symbols.push(`Class: ${node.name.text}`);
            } else if (ts.isInterfaceDeclaration(node)) {
              symbols.push(`Interface: ${node.name.text}`);
            } else if (ts.isFunctionDeclaration(node) && node.name) {
              symbols.push(`Function: ${node.name.text}`);
            } else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
              symbols.push(`Method: ${node.name.text}`);
            } else if (ts.isVariableStatement(node)) {
              node.declarationList.declarations.forEach((decl) => {
                if (ts.isIdentifier(decl.name)) {
                  symbols.push(`Variable: ${decl.name.text}`);
                }
              });
            }
            ts.forEachChild(node, visit);
          }

          visit(sourceFile);
          return symbols.length ? symbols.join('\n') : 'No symbols found.';
        },
      },

      class_diagram: {
        name: 'class_diagram',
        description: 'Generate a Mermaid class diagram from a TypeScript file.',
        group: 'code',
        readOnly: true,
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the file.' },
          },
          required: ['path'],
        },
        execute: async ({ path }: { path: string }, _abortSignal?: AbortSignal, scope?: ToolExecutionScope) => {
          const ts = await loadTypeScript();
          const { targetPath, workspaceRoot } = await this.resolveWorkspaceInput(path, scope);
          const validatedPath = await this.fileValidator.validatePath(targetPath, workspaceRoot);
          const sourceText = await readFile(validatedPath, 'utf8');
          const sourceFile = ts.createSourceFile(validatedPath, sourceText, ts.ScriptTarget.Latest, true);

          let mermaid = 'classDiagram\n';

          function visit(node: ts.Node) {
            if (ts.isClassDeclaration(node) && node.name) {
              mermaid += `  class ${node.name.text} {\n`;
              node.members.forEach((member) => {
                if (ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name)) {
                  mermaid += `    +${member.name.text}\n`;
                } else if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
                  mermaid += `    +${member.name.text}()\n`;
                }
              });
              mermaid += `  }\n`;

              if (node.heritageClauses) {
                node.heritageClauses.forEach((clause) => {
                  clause.types.forEach((type) => {
                    if (ts.isIdentifier(type.expression)) {
                      const relation = clause.token === ts.SyntaxKind.ExtendsKeyword ? '<|--' : '..|>';
                      mermaid += `  ${type.expression.text} ${relation} ${node.name?.text}\n`;
                    }
                  });
                });
              }
            }
            ts.forEachChild(node, visit);
          }

          visit(sourceFile);
          return mermaid;
        },
      },

      file_edit_range: {
        name: 'file_edit_range',
        description:
          'Standard editing tool to replace or delete a specific line range in a code file. Lines are 1-indexed and inclusive. Pass content: "" to delete the specified line range cleanly, and optional expectedFirstLine to verify startLine content before modifying. Returns a compact 3-line-context snippet with line numbers. Preferred over file_replace_text and file_write for surgical edits.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the file.' },
            startLine: { type: 'number', description: 'Starting line number (1-indexed positive integer).' },
            endLine: { type: 'number', description: 'Ending line number (1-indexed positive integer, inclusive, >= startLine).' },
            content: { type: 'string', description: 'New content to replace the range, or "" (empty string) to delete those lines.' },
            expectedFirstLine: {
              type: 'string',
              description:
                'Optional safeguard: expected text of startLine (compared trimmed). Aborts without writing and shows actual surrounding lines if it does not match.',
            },
          },
          required: ['path', 'startLine', 'endLine', 'content'],
        },
        execute: async (
          {
            path,
            startLine,
            endLine,
            content,
            expectedFirstLine,
          }: { path: string; startLine: number; endLine: number; content: string; expectedFirstLine?: string },
          _abortSignal?: AbortSignal,
          scope?: ToolExecutionScope,
        ) => {
          const { targetPath, workspaceRoot } = await this.resolveWorkspaceInput(path, scope);
          const validatedPath = await this.fileValidator.validateWritablePath(targetPath, workspaceRoot);
          const sourceText = await readFile(validatedPath, 'utf8');
          const lines = sourceText.split('\n');

          validateEditLineRange(startLine, endLine, lines.length);
          assertExpectedFirstLine(lines, startLine, path, expectedFirstLine);

          const before = lines.slice(0, startLine - 1);
          const after = lines.slice(endLine);

          const newText = (content === '' ? [...before, ...after] : [...before, content, ...after]).join('\n');
          await writeFile(validatedPath, newText, 'utf8');
          const insertedLines = content === '' ? 0 : content.split('\n').length;
          const snippet = buildEditRangeSnippet(newText, startLine, insertedLines);
          const summary =
            content === ''
              ? `Successfully deleted lines ${startLine} to ${endLine} in ${path}.`
              : `Successfully replaced lines ${startLine} to ${endLine} in ${path}.`;
          return `${summary}\n${snippet}`;
        },
      },

      grep_search: {
        name: 'grep_search',
        description:
          'Primary tool for code search (supports regex). Respects .gitignore by default (set includeIgnored: true to search ignored files). Bounds output with maxResults (default 50, max 500) and truncates lines over 300 chars. Supports glob filtering, contextLines (-C), and mode ("content" | "files_only" | "count"). Use this before falling back to file_search or run_shell.',
        group: 'code',
        readOnly: true,
        parametersSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search query (regex supported).' },
            dirPath: { type: 'string', description: 'Absolute or workspace-relative path to search in. Default is workspace root.' },
            path: { type: 'string', description: 'Alias for dirPath. Absolute or workspace-relative path to search in.' },
            includeIgnored: {
              type: 'boolean',
              description: 'When true, include files ignored by .gitignore (--no-ignore). Defaults to false.',
            },
            maxResults: {
              type: 'number',
              description: 'Maximum number of matches/entries to return (default: 50, max: 500).',
            },
            glob: {
              type: 'string',
              description: 'Optional glob filter to restrict searched files (e.g. "*.ts", "src/**/*.test.ts").',
            },
            contextLines: {
              type: 'number',
              description: 'Optional number of context lines before and after each match (like rg -C; content mode only, 0-10).',
            },
            mode: {
              type: 'string',
              enum: ['content', 'files_only', 'count'],
              description: 'Output mode: "content" (default), "files_only" (paths only), or "count" (per-file match counts).',
            },
          },
          required: ['query'],
        },
        execute: async (input: GrepSearchInput, abortSignal?: AbortSignal, scope?: ToolExecutionScope) => {
          const { targetPath, workspaceRoot } = await this.resolveWorkspaceInput(input.dirPath || input.path || '.', scope);
          const validatedPath = await this.fileValidator.validatePath(targetPath, workspaceRoot);
          const opts = normalizeGrepOptions(input);
          return this.runGrepSearch(input.query, validatedPath, opts, abortSignal);
        },
      },

      project_structure: {
        name: 'project_structure',
        description: 'Get the structure of a directory as a tree. Can optionally parse TypeScript imports and exports.',
        group: 'code',
        readOnly: true,
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the directory.' },
            depth: { type: 'number', description: 'Maximum depth for recursive traversal. Default is 3.' },
            includes: { type: 'array', items: { type: 'string' }, description: 'Substrings to include (matches file/dir name).' },
            excludes: { type: 'array', items: { type: 'string' }, description: 'Substrings to exclude (matches file/dir name).' },
            parseImportsExports: { type: 'boolean', description: 'If true, parses TS/JS files to list imports and exports.' },
          },
          required: ['path'],
        },
        execute: async (
          {
            path,
            depth = 3,
            includes,
            excludes,
            parseImportsExports,
          }: {
            path: string;
            depth?: number;
            includes?: string[];
            excludes?: string[];
            parseImportsExports?: boolean;
          },
          _abortSignal?: AbortSignal,
          scope?: ToolExecutionScope,
        ) => {
          const ts = parseImportsExports ? await loadTypeScript() : undefined;
          const { targetPath, workspaceRoot } = await this.resolveWorkspaceInput(path, scope);
          const validatedPath = await this.fileValidator.validatePath(targetPath, workspaceRoot);

          const pathStat = await stat(validatedPath);
          if (!pathStat.isDirectory()) {
            throw new Error('Path must be a directory');
          }

          async function buildTree(currentPath: string, currentDepth: number): Promise<string> {
            if (currentDepth > depth) return '';

            let entries = await readdir(currentPath, { withFileTypes: true });

            if (includes && includes.length > 0) {
              entries = entries.filter((e) => includes.some((inc) => e.name.includes(inc)) || e.isDirectory());
            }

            if (excludes && excludes.length > 0) {
              entries = entries.filter((e) => !excludes.some((exc) => e.name.includes(exc)));
            }

            entries.sort((a, b) => {
              if (a.isDirectory() && !b.isDirectory()) return -1;
              if (!a.isDirectory() && b.isDirectory()) return 1;
              return a.name.localeCompare(b.name);
            });

            let result = '';
            for (let i = 0; i < entries.length; i++) {
              const entry = entries[i];
              const isLast = i === entries.length - 1;
              const prefix = isLast ? '└── ' : '├── ';
              const childPrefix = isLast ? '    ' : '│   ';

              result += `${prefix}${entry.name}\n`;

              const fullPath = join(currentPath, entry.name);

              if (entry.isDirectory()) {
                const childTree = await buildTree(fullPath, currentDepth + 1);
                if (childTree) {
                  result += childTree
                    .split('\n')
                    .filter((l) => l)
                    .map((l) => `${childPrefix}${l}\n`)
                    .join('');
                }
              } else if (parseImportsExports && ts && /\.(ts|tsx|js|jsx)$/.test(entry.name)) {
                try {
                  const parser = ts;
                  const sourceText = await readFile(fullPath, 'utf8');
                  const sourceFile = parser.createSourceFile(fullPath, sourceText, parser.ScriptTarget.Latest, true);
                  const imports: string[] = [];
                  const exports: string[] = [];

                  function visit(node: ts.Node) {
                    if (parser.isImportDeclaration(node)) {
                      const moduleSpecifier = node.moduleSpecifier;
                      if (parser.isStringLiteral(moduleSpecifier)) {
                        imports.push(moduleSpecifier.text);
                      }
                    } else if (parser.isExportDeclaration(node)) {
                      if (node.moduleSpecifier && parser.isStringLiteral(node.moduleSpecifier)) {
                        exports.push(node.moduleSpecifier.text);
                      }
                    } else if (parser.isExportAssignment(node)) {
                      exports.push('default');
                    } else if (parser.isFunctionDeclaration(node) && node.modifiers?.some((m) => m.kind === parser.SyntaxKind.ExportKeyword)) {
                      if (node.name) exports.push(node.name.text);
                    } else if (parser.isClassDeclaration(node) && node.modifiers?.some((m) => m.kind === parser.SyntaxKind.ExportKeyword)) {
                      if (node.name) exports.push(node.name.text);
                    } else if (parser.isVariableStatement(node) && node.modifiers?.some((m) => m.kind === parser.SyntaxKind.ExportKeyword)) {
                      node.declarationList.declarations.forEach((decl) => {
                        if (parser.isIdentifier(decl.name)) exports.push(decl.name.text);
                      });
                    }
                    parser.forEachChild(node, visit);
                  }
                  visit(sourceFile);

                  if (imports.length > 0) {
                    result += `${childPrefix}  Imports: ${imports.slice(0, 3).join(', ')}${imports.length > 3 ? '...' : ''}\n`;
                  }
                  if (exports.length > 0) {
                    result += `${childPrefix}  Exports: ${exports.slice(0, 3).join(', ')}${exports.length > 3 ? '...' : ''}\n`;
                  }
                } catch (_e) {
                  // Ignore parsing errors
                }
              }
            }
            return result;
          }

          const treeStr = await buildTree(validatedPath, 1);
          return `${path}\n${treeStr}`;
        },
      },
    };
  }
}
