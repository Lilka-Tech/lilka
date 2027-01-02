export type FileSystemToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  source: string;
  seedVersion?: number;
  readOnly?: boolean;
};

export const FILESYSTEM_SHARED = `import { execFile } from 'node:child_process';
import { opendir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

export type ToolContext = { projectRoot?: string | null; agentsRoot?: string | null; projectId?: string | null };

export const MAX_DIR_LIST_ENTRIES = 500;
export const DEFAULT_FILE_READ_LINES = 400;
export const DEFAULT_FILE_READ_BYTES = 32 * 1024;
export const MAX_FILE_FIND_RESULTS = 200;
const FIND_SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', 'target', 'coverage', '.hg', '.svn']);
const MAX_SNIPPET_LINES = 15;
const MAX_NEAREST_SCAN_LINES = 50_000;

export function projectRoot(context: ToolContext): string {
  const root = context.projectRoot?.trim();
  if (!root) throw new Error('This tool requires an active project workspace');
  return resolve(root);
}

export function resolveUserPath(input: string, base: string): string {
  if (!input?.trim()) throw new Error('Path is required');
  const expanded = input === '~' ? homedir() : input.startsWith('~/') ? homedir() + input.slice(1) : input;
  return resolve(base, expanded);
}

export function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function resolveAgentsHome(): string {
  const configured = process.env.LILKA_AGENTS_HOME?.trim();
  return resolve(configured || join(homedir(), '.agents'));
}

export function isUnrestrictedFsEnabled(): boolean {
  return process.env.LILKA_CLI_UNRESTRICTED_FS === 'true';
}

export function assertNotSecretFile(resolved: string, agentsRoot?: string): void {
  const normalized = resolved.replaceAll('\\\\', '/');
  const name = basename(normalized);
  const isEnvSecret =
    (name === '.env' || name.startsWith('.env.')) &&
    name !== '.env.example' &&
    name !== '.env.sample' &&
    name !== '.env.template';
  const insideAgents =
    normalized.includes('/.agents/') ||
    normalized.endsWith('/.agents/.env') ||
    isInside(agentsRoot ?? resolveAgentsHome(), resolved);
  if (name === '.local-secret-cache-key' || name === '.oauth-key' || (isEnvSecret && insideAgents)) {
    throw new Error('Access to secret file "' + name + '" is blocked. Use request_secrets instead.');
  }
}

function createFsError(message: string, code?: string): Error {
  const err = new Error(message) as NodeJS.ErrnoException;
  if (code) err.code = code;
  return err;
}

async function canonical(path: string, displayPath?: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw createFsError('File or directory not found: "' + (displayPath ?? path) + '"', 'ENOENT');
    }
    throw new Error('Invalid path - ' + (error instanceof Error ? error.message : String(error)));
  }
}

async function existingAncestor(path: string): Promise<string> {
  let current = resolve(path);
  for (;;) {
    try {
      await realpath(current);
      return current;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const parent = dirname(current);
      if (parent === current) throw new Error('No existing parent directory found for "' + path + '"');
      current = parent;
    }
  }
}

async function canonicalAgentsHome(): Promise<string> {
  const agentsRoot = resolveAgentsHome();
  const existing = await realpath(agentsRoot).catch(() => null);
  if (existing) return existing;
  try {
    const ancestor = await existingAncestor(dirname(agentsRoot));
    return resolve(await canonical(ancestor), relative(ancestor, agentsRoot));
  } catch {
    return agentsRoot;
  }
}

export async function readablePath(input: string, context: ToolContext): Promise<string> {
  const requestedRoot = projectRoot(context);
  const root = await canonical(requestedRoot);
  const resolved = await canonical(resolveUserPath(input, requestedRoot), input);
  const agents = await canonicalAgentsHome();
  assertNotSecretFile(resolved, agents);
  if (!isUnrestrictedFsEnabled() && !isInside(root, resolved) && !isInside(agents, resolved))
    throw new Error('Path "' + resolved + '" is outside the workspace boundary');
  return resolved;
}

export async function writablePath(input: string, context: ToolContext): Promise<string> {
  const requestedRoot = projectRoot(context);
  const root = await canonical(requestedRoot);
  const absolute = resolveUserPath(input, requestedRoot);
  const existing = await realpath(absolute).catch(() => null);
  let resolved = existing;
  if (!resolved) {
    const ancestor = await existingAncestor(dirname(absolute));
    resolved = resolve(await canonical(ancestor), relative(ancestor, absolute));
  }
  const agents = await canonicalAgentsHome();
  assertNotSecretFile(resolved, agents);
  if (!isUnrestrictedFsEnabled() && !isInside(root, resolved)) throw new Error('Path "' + resolved + '" is outside the workspace boundary');
  return resolved;
}

export async function listDirectory(input: string, context: ToolContext): Promise<string> {
  const path = await readablePath(input, context);
  const rawEntries: Array<{ name: string; isDir: boolean }> = [];
  const directory = await opendir(path);
  for await (const entry of directory) {
    rawEntries.push({ name: entry.name, isDir: entry.isDirectory() });
  }
  rawEntries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const total = rawEntries.length;
  const visible = rawEntries.slice(0, MAX_DIR_LIST_ENTRIES);
  const formatted: string[] = [];
  for (const item of visible) {
    const stats = await stat(join(path, item.name)).catch(() => null);
    if (!stats) continue;
    formatted.push(
      item.isDir
        ? '[dir] ' + item.name + '/'
        : '[file] ' + item.name + ' (' + stats.size + ' bytes, ' + stats.mtime.toISOString().split('T')[0] + ')',
    );
  }
  if (total > MAX_DIR_LIST_ENTRIES) {
    formatted.push('... (truncated: showing ' + MAX_DIR_LIST_ENTRIES + ' of ' + total + ' entries; use file_find with a pattern to filter)');
  }
  return formatted.join('\\n');
}

export function splitFileLines(content: string): string[] {
  if (content.length === 0) return [];
  const raw = content.split('\\n');
  return content.endsWith('\\n') ? raw.slice(0, -1) : raw;
}

function truncateUtf8(text: string, maxBytes: number): string {
  const buf = Buffer.from(text, 'utf8');
  if (buf.byteLength <= maxBytes) return text;
  return buf.subarray(0, maxBytes).toString('utf8') + '... [line truncated at 32 KiB]';
}

export function formatFileSlice(
  displayPath: string,
  content: string,
  options: { startLine: number; endLine?: number; lineNumbers: boolean; defaultMaxLines?: number; maxBytes?: number },
): string {
  const lines = splitFileLines(content);
  const total = lines.length;
  if (total === 0) return '[' + displayPath + ': lines 0-0 of 0]';
  if (options.startLine > total) {
    return '[' + displayPath + ': lines 0-0 of ' + total + '] (requested startLine ' + options.startLine + ' exceeds file length of ' + total + ' lines)';
  }
  const maxBytes = options.maxBytes ?? DEFAULT_FILE_READ_BYTES;
  const targetEnd =
    options.endLine !== undefined
      ? Math.min(options.endLine, total)
      : Math.min(options.startLine + (options.defaultMaxLines ?? DEFAULT_FILE_READ_LINES) - 1, total);
  const emitted: string[] = [];
  let bytes = 0;
  let actualEnd = options.startLine - 1;
  let byteTruncated = false;
  for (let lineNo = options.startLine; lineNo <= targetEnd; lineNo += 1) {
    const rawLine = lines[lineNo - 1] ?? '';
    const formatted = options.lineNumbers ? lineNo + '| ' + rawLine : rawLine;
    const lineBytes = Buffer.byteLength(formatted, 'utf8') + (emitted.length > 0 ? 1 : 0);
    if (bytes + lineBytes > maxBytes) {
      byteTruncated = true;
      if (emitted.length === 0) {
        emitted.push(truncateUtf8(formatted, maxBytes));
        actualEnd = lineNo;
      }
      break;
    }
    emitted.push(formatted);
    bytes += lineBytes;
    actualEnd = lineNo;
  }
  const header = '[' + displayPath + ': lines ' + options.startLine + '-' + actualEnd + ' of ' + total + ']';
  const remaining = total - actualEnd;
  const hitDefaultCap = options.endLine === undefined && remaining > 0;
  if (remaining > 0 && (hitDefaultCap || byteTruncated)) {
    const next = actualEnd + 1;
    const hint =
      '... (' +
      remaining +
      ' more lines; use file_read_range or file_read({ path: ' +
      JSON.stringify(displayPath) +
      ', startLine: ' +
      next +
      ', endLine: ' +
      (next + 400) +
      ' }) to read more)';
    return header + '\\n' + emitted.join('\\n') + '\\n' + hint;
  }
  if (byteTruncated) {
    return header + '\\n' + emitted.join('\\n') + '\\n... (line ' + actualEnd + ' truncated at 32 KiB)';
  }
  return header + '\\n' + emitted.join('\\n');
}

function normalizeWs(text: string): string {
  return text.trim().replace(/\\s+/g, ' ');
}

function diceSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i += 1) {
    const pair = a.slice(i, i + 2);
    bigrams.set(pair, (bigrams.get(pair) ?? 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const pair = b.slice(i, i + 2);
    const count = bigrams.get(pair) ?? 0;
    if (count > 0) {
      overlap += 1;
      bigrams.set(pair, count - 1);
    }
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

function lineSimilarity(a: string, b: string): number {
  const na = normalizeWs(a);
  const nb = normalizeWs(b);
  if (!na || !nb) return na === nb ? 1 : 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) {
    return 0.85 * (Math.min(na.length, nb.length) / Math.max(na.length, nb.length));
  }
  return diceSimilarity(na, nb);
}

function formatNumberedRange(lines: string[], startLine: number, endLine: number): string {
  const out: string[] = [];
  for (let lineNo = startLine; lineNo <= endLine; lineNo += 1) {
    out.push(lineNo + '| ' + (lines[lineNo - 1] ?? ''));
  }
  return out.join('\\n');
}

export function findNearestMatch(content: string, search: string): { line: number; snippet: string } | null {
  const fileLines = splitFileLines(content);
  const searchLines = splitFileLines(search);
  if (fileLines.length === 0 || searchLines.length === 0) return null;
  let anchorIdx = searchLines.findIndex((line) => normalizeWs(line).length > 0);
  if (anchorIdx === -1) anchorIdx = 0;
  const anchorText = searchLines[anchorIdx] ?? '';
  const limit = Math.min(fileLines.length, MAX_NEAREST_SCAN_LINES);
  let bestScore = 0;
  let bestLine = 1;
  for (let i = 0; i < limit; i += 1) {
    const anchorScore = lineSimilarity(fileLines[i] ?? '', anchorText);
    let score = anchorScore;
    let candidateStart = i - anchorIdx;
    if (searchLines.length > 1) {
      if (anchorScore >= 0.35) {
        let sum = 0;
        for (let j = 0; j < searchLines.length; j += 1) {
          const idx = candidateStart + j;
          const fileLine = idx >= 0 && idx < fileLines.length ? fileLines[idx] : '';
          sum += lineSimilarity(fileLine ?? '', searchLines[j] ?? '');
        }
        score = sum / searchLines.length;
      } else {
        score = anchorScore * 0.5;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestLine = Math.min(Math.max(1, candidateStart + 1), fileLines.length);
      if (bestScore >= 1) break;
    }
  }
  if (bestScore < 0.3) return null;
  const start = bestLine === fileLines.length ? Math.max(1, fileLines.length - 2) : Math.max(1, bestLine - 1);
  const end = Math.min(fileLines.length, start + 2);
  return { line: bestLine, snippet: formatNumberedRange(fileLines, start, end) };
}

function findOccurrencesWithLines(content: string, search: string): Array<{ index: number; line: number }> {
  const matches: Array<{ index: number; line: number }> = [];
  let cursor = 0;
  let line = 1;
  let scanFrom = 0;
  for (;;) {
    const idx = content.indexOf(search, scanFrom);
    if (idx === -1) break;
    for (let i = cursor; i < idx; i += 1) {
      if (content.charCodeAt(i) === 10) line += 1;
    }
    matches.push({ index: idx, line });
    cursor = idx;
    scanFrom = idx + search.length;
  }
  return matches;
}

function buildEditSnippet(content: string, ranges: Array<{ startLine: number; endLine: number }>): string {
  const lines = splitFileLines(content);
  if (lines.length === 0) return '(file is now empty)';
  const expanded = ranges
    .map((r) => ({ start: Math.max(1, r.startLine - 2), end: Math.min(lines.length, r.endLine + 2) }))
    .sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const win of expanded) {
    const prev = merged[merged.length - 1];
    if (prev && win.start <= prev.end + 1) {
      prev.end = Math.max(prev.end, win.end);
    } else {
      merged.push({ ...win });
    }
  }
  const output: string[] = [];
  let remainingBudget = MAX_SNIPPET_LINES;
  for (let idx = 0; idx < Math.min(merged.length, 3) && remainingBudget > 0; idx += 1) {
    if (idx > 0) output.push('...');
    const win = merged[idx];
    const count = win.end - win.start + 1;
    if (count <= remainingBudget) {
      output.push(formatNumberedRange(lines, win.start, win.end));
      remainingBudget -= count;
    } else {
      const head = Math.max(2, Math.floor((remainingBudget - 1) / 2));
      const tail = Math.max(1, remainingBudget - head - 1);
      output.push(formatNumberedRange(lines, win.start, win.start + head - 1));
      output.push('... (' + (count - head - tail) + ' more lines)');
      output.push(formatNumberedRange(lines, win.end - tail + 1, win.end));
      remainingBudget = 0;
    }
  }
  if (merged.length > 3) {
    output.push('... (+' + (merged.length - 3) + ' more edited region(s))');
  }
  return output.join('\\n');
}

export type ReplaceEdit = { search: string; replace: string; replaceAll: boolean };

export function applyReplaceEdits(
  content: string,
  requested: string,
  edits: ReplaceEdit[],
): { updated: string; totalOccurrences: number; snippet: string } {
  let working = content;
  let totalOccurrences = 0;
  let editedRanges: Array<{ startLine: number; endLine: number }> = [];
  for (const edit of edits) {
    if (!edit.search) throw new Error('Search text cannot be empty');
    const matches = findOccurrencesWithLines(working, edit.search);
    if (matches.length === 0) {
      const nearest = findNearestMatch(working, edit.search);
      if (nearest) {
        throw new Error('Text to replace not found in ' + requested + '. Closest match near line ' + nearest.line + ':\\n' + nearest.snippet);
      }
      throw new Error('Text to replace not found in ' + requested);
    }
    if (!edit.replaceAll && matches.length > 1) {
      const previewLines = matches.slice(0, 10).map((m) => m.line).join(', ');
      const suffix = matches.length > 10 ? ', ... (+' + (matches.length - 10) + ' more)' : '';
      throw new Error(
        'Found ' +
          matches.length +
          ' occurrences at lines ' +
          previewLines +
          suffix +
          ' in ' +
          requested +
          ' with replaceAll=false. Provide more surrounding context or set replaceAll: true.',
      );
    }
    const searchNewlines = edit.search.split('\\n').length - 1;
    const replaceNewlines = edit.replace.split('\\n').length - 1;
    const lineDelta = replaceNewlines - searchNewlines;
    const newRanges: Array<{ startLine: number; endLine: number }> = [];
    let cumulativeShift = 0;
    for (const match of matches) {
      const startLine = match.line + cumulativeShift;
      const endLine = startLine + replaceNewlines;
      newRanges.push({ startLine, endLine });
      cumulativeShift += lineDelta;
    }
    editedRanges = editedRanges.map((range) => {
      let shift = 0;
      for (const match of matches) {
        if (match.line < range.startLine) shift += lineDelta;
      }
      return { startLine: range.startLine + shift, endLine: range.endLine + shift };
    });
    editedRanges.push(...newRanges);
    working = working.split(edit.search).join(edit.replace);
    totalOccurrences += matches.length;
  }
  return { updated: working, totalOccurrences, snippet: buildEditSnippet(working, editedRanges) };
}

function globToRegExp(glob: string): RegExp {
  let regex = '^';
  let i = 0;
  while (i < glob.length) {
    const ch = glob[i];
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          regex += '(?:.*/)?';
          i += 3;
        } else {
          regex += '.*';
          i += 2;
        }
      } else {
        regex += '[^/]*';
        i += 1;
      }
    } else if (ch === '?') {
      regex += '[^/]';
      i += 1;
    } else if (ch === '{') {
      const close = glob.indexOf('}', i + 1);
      if (close !== -1) {
        const parts = glob
          .slice(i + 1, close)
          .split(',')
          .map((part) => part.replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&'));
        regex += '(?:' + parts.join('|') + ')';
        i = close + 1;
      } else {
        regex += '\\\\{';
        i += 1;
      }
    } else if (ch === '[') {
      const close = glob.indexOf(']', i + 1);
      if (close !== -1) {
        const body = glob.slice(i + 1, close);
        regex += '[' + (body.startsWith('!') ? '^' + body.slice(1) : body) + ']';
        i = close + 1;
      } else {
        regex += '\\\\[';
        i += 1;
      }
    } else if (/[.+^$|()\\\\]/.test(ch)) {
      regex += '\\\\' + ch;
      i += 1;
    } else {
      regex += ch;
      i += 1;
    }
  }
  return new RegExp(regex + '$');
}

export function createFindMatcher(pattern: string): (relPath: string) => boolean {
  const normalized = pattern.replaceAll('\\\\', '/').replace(/^\\.\\//, '');
  const isGlob = /[*?[\\]{}]/.test(normalized);
  const matchAgainstFull = normalized.includes('/');
  if (!isGlob) {
    return matchAgainstFull
      ? (relPath: string) => relPath.includes(normalized)
      : (relPath: string) => basename(relPath).includes(normalized);
  }
  const re = globToRegExp(normalized);
  return matchAgainstFull ? (relPath: string) => re.test(relPath) : (relPath: string) => re.test(basename(relPath));
}

function listFilesWithRg(searchRoot: string): Promise<string[] | null> {
  return new Promise((resolvePromise) => {
    execFile(
      'rg',
      ['--files', '--no-require-git', '--hidden', '--glob', '!.git', '--glob', '!node_modules'],
      { cwd: searchRoot, maxBuffer: 10 * 1024 * 1024, timeout: 30_000 },
      (error, stdout) => {
        if (error) {
          const code = (error as NodeJS.ErrnoException & { status?: number; code?: string | number }).code;
          if (code === 1) {
            resolvePromise([]);
            return;
          }
          resolvePromise(null);
          return;
        }
        const files = stdout
          .split('\\n')
          .map((line) => line.trim().replaceAll('\\\\', '/').replace(/^\\.\\//, ''))
          .filter(Boolean);
        resolvePromise(files);
      },
    );
  });
}

async function listFilesWithJsFallback(searchRoot: string): Promise<string[]> {
  const files: string[] = [];
  let visited = 0;
  const walk = async (directory: string): Promise<void> => {
    const dir = await opendir(directory).catch(() => null);
    if (!dir) return;
    for await (const entry of dir) {
      visited += 1;
      if (visited > 100_000) return;
      const full = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!FIND_SKIP_DIRS.has(entry.name)) await walk(full);
      } else if (entry.isFile()) {
        files.push(relative(searchRoot, full).replaceAll('\\\\', '/'));
      }
    }
  };
  await walk(searchRoot);
  return files;
}

export async function findMatchingFiles(targetPath: string, pattern: string, context: ToolContext): Promise<string> {
  if (!pattern) throw new Error('Pattern cannot be empty');
  const searchRoot = await readablePath(targetPath, context);
  const wsRoot = await canonical(projectRoot(context));
  const matcher = createFindMatcher(pattern);
  const allFiles = (await listFilesWithRg(searchRoot)) ?? (await listFilesWithJsFallback(searchRoot));
  const matched: string[] = [];
  for (const rel of allFiles) {
    if (!matcher(rel)) continue;
    const full = join(searchRoot, rel);
    matched.push(isInside(wsRoot, full) ? relative(wsRoot, full).replaceAll('\\\\', '/') : full);
  }
  matched.sort((a, b) => a.localeCompare(b));
  if (matched.length === 0) return 'No files matching "' + pattern + '"';
  if (matched.length > MAX_FILE_FIND_RESULTS) {
    return (
      matched.slice(0, MAX_FILE_FIND_RESULTS).join('\\n') +
      '\\n... (truncated: showing ' +
      MAX_FILE_FIND_RESULTS +
      ' of ' +
      matched.length +
      ' matching files; narrow your pattern or path to see more)'
    );
  }
  return matched.join('\\n');
}
`;

export const FILESYSTEM_TOOL_SPECS: readonly FileSystemToolSpec[] = [
  {
    slug: 'file_read',
    seedVersion: 5,
    readOnly: true,
    description:
      'Read UTF-8 text content of a single file with 1-based line numbers ("1| <line>") and a compact header "[<path>: lines <start>-<end> of <total>]". Defaults to a safe cap of 400 lines / 32 KiB with a continuation hint when truncated; pass startLine/endLine (or offset/limit) to read specific sections, or lineNumbers: false to omit line-number prefixes.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or workspace-relative path to the file that should be read.' },
        startLine: { type: 'number', description: 'Optional 1-based first line to read (default: 1; alias: offset).' },
        endLine: { type: 'number', description: 'Optional 1-based last line to read, inclusive (>= startLine).' },
        offset: { type: 'number', description: 'Alias for startLine: 1-based first line to read.' },
        limit: { type: 'number', description: 'Optional maximum number of lines to read when endLine is omitted (default: 400).' },
        lineNumbers: { type: 'boolean', description: 'When true (default), prefixes each line with "N| ". Set false to omit line numbers.' },
      },
      required: ['path'],
    },
    source: `import { readFile } from 'node:fs/promises';
import { DEFAULT_FILE_READ_LINES, formatFileSlice, readablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await readablePath(requested, context);
  const startRaw = input.startLine ?? input.offset;
  const startLine = startRaw === undefined ? 1 : Number(startRaw);
  if (!Number.isInteger(startLine) || startLine < 1) {
    throw new Error('Invalid startLine/offset: must be a positive 1-based integer.');
  }
  let endLine: number | undefined;
  if (input.endLine !== undefined) {
    endLine = Number(input.endLine);
    if (!Number.isInteger(endLine) || endLine < startLine) {
      throw new Error('Invalid endLine: must be a 1-based integer >= startLine.');
    }
  }
  let defaultMaxLines = DEFAULT_FILE_READ_LINES;
  if (input.limit !== undefined) {
    const limit = Number(input.limit);
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error('Invalid limit: must be a positive integer.');
    }
    defaultMaxLines = limit;
  }
  const content = await readFile(path, 'utf-8');
  return formatFileSlice(requested, content, {
    startLine,
    endLine,
    lineNumbers: input.lineNumbers !== false,
    defaultMaxLines,
  });
}
`,
  },
  {
    slug: 'file_line_count',
    seedVersion: 5,
    readOnly: true,
    description:
      'Count the number of lines in a text file. Use this to size a file before choosing between full reads and targeted range reads. Returns a short "Line count: N" response.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Absolute or workspace-relative path to the target file.' } },
      required: ['path'],
    },
    source: `import { readFile } from 'node:fs/promises';
import { readablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const path = await readablePath(String(input.path ?? ''), context);
  const content = await readFile(path, 'utf-8');
  return 'Line count: ' + content.split('\\n').length;
}
`,
  },
  {
    slug: 'file_stat',
    seedVersion: 5,
    readOnly: true,
    description:
      'Inspect file or directory metadata without reading content. Returns size, created/modified/access times, and whether the path is a file or directory. Use this to verify existence, freshness, and type before destructive operations.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Absolute or workspace-relative path to inspect.' } },
      required: ['path'],
    },
    source: `import { stat } from 'node:fs/promises';
import { readablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await readablePath(requested, context);
  const stats = await stat(path);
  return [
    'File: ' + requested,
    'Size: ' + stats.size + ' bytes',
    'Created: ' + (stats.birthtime?.toISOString() || 'N/A'),
    'Modified: ' + stats.mtime.toISOString(),
    'Accessed: ' + stats.atime.toISOString(),
    'Is Directory: ' + stats.isDirectory(),
    'Is File: ' + stats.isFile(),
  ].join('\\n');
}
`,
  },
  {
    slug: 'file_read_range',
    seedVersion: 6,
    readOnly: true,
    description:
      'Read an inclusive 1-based line range from a text file with 1-based line numbers ("N| <line>") and a header "[<path>: lines <start>-<end> of <total>]". Accepts startLine/endLine (or aliases start/end); when endLine/end is omitted it defaults to startLine + 399 (400 lines), clamps safely to file length, caps output at 32 KiB, and supports lineNumbers: false to omit prefixes.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or workspace-relative file path.' },
        startLine: { type: 'number', description: 'First 1-based line to read, inclusive (alias: start).' },
        endLine: {
          type: 'number',
          description:
            'Optional last 1-based line to read, inclusive, >= startLine; defaults to startLine + 399 and clamps safely to total line count (alias: end).',
        },
        start: { type: 'number', description: 'Alias for startLine: first 1-based line to read, inclusive.' },
        end: { type: 'number', description: 'Alias for endLine: optional last 1-based line to read, inclusive, >= start (defaults to start + 399).' },
        lineNumbers: { type: 'boolean', description: 'When true (default), prefixes each line with "N| ". Set false to omit line numbers.' },
      },
      required: ['path'],
    },
    source: `import { readFile } from 'node:fs/promises';
import { formatFileSlice, readablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await readablePath(requested, context);
  const start = Number(input.startLine ?? input.start);
  const endRaw = input.endLine ?? input.end;
  const end = endRaw === undefined || endRaw === null ? start + 399 : Number(endRaw);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
    throw new Error('Invalid line range: provide 1-based integers via startLine/endLine (or start/end) with 1 <= start <= end (endLine defaults to startLine + 399 when omitted).');
  }
  const content = await readFile(path, 'utf-8');
  return formatFileSlice(requested, content, {
    startLine: start,
    endLine: end,
    lineNumbers: input.lineNumbers !== false,
  });
}
`,
  },
  {
    slug: 'file_diff',
    seedVersion: 5,
    readOnly: true,
    description:
      'Compare two text files line by line and return simple removed/added line markers. Use this for quick local comparisons when git diff is not the right source. For repository changes, prefer git tools.',
    parameters: {
      type: 'object',
      properties: {
        fileA: { type: 'string', description: 'Path to the baseline file.' },
        fileB: { type: 'string', description: 'Path to the comparison file.' },
      },
      required: ['fileA', 'fileB'],
    },
    source: `import { readFile } from 'node:fs/promises';
import { readablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const fileA = await readablePath(String(input.fileA ?? ''), context);
  const fileB = await readablePath(String(input.fileB ?? ''), context);
  const [contentA, contentB] = await Promise.all([readFile(fileA, 'utf-8'), readFile(fileB, 'utf-8')]);
  const linesA = contentA.split('\\n');
  const linesB = contentB.split('\\n');
  const diff: string[] = [];
  for (let index = 0; index < Math.max(linesA.length, linesB.length); index += 1) {
    const lineA = linesA[index] ?? '';
    const lineB = linesB[index] ?? '';
    if (lineA !== lineB) diff.push('- ' + lineA, '+ ' + lineB);
  }
  return diff.length > 0 ? diff.join('\\n') : 'Files are identical';
}
`,
  },
  {
    slug: 'file_list',
    seedVersion: 5,
    readOnly: true,
    description:
      'List immediate entries in a directory (non-recursive), capped at 500 entries with a truncation note if larger. Returns a newline-separated string (NOT an array) of deterministically sorted entries (directories first, then files): "[dir] <name>/" or "[file] <name> (<size> bytes, <YYYY-MM-DD>)". Split on "\\n" to iterate in code.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Directory path to list. Defaults to ".".' } },
      required: [],
    },
    source: `import { listDirectory, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const target = typeof input.path === 'string' && input.path.trim() ? input.path : '.';
  return listDirectory(target, context);
}
`,
  },
  {
    slug: 'dir_list',
    seedVersion: 5,
    readOnly: true,
    description:
      'List immediate directory contents (non-recursive), capped at 500 entries with a truncation note if larger. Returns a newline-separated string (NOT an array) of deterministically sorted entries (directories first, then files): "[dir] <name>/" or "[file] <name> (<size> bytes, <YYYY-MM-DD>)". Split on "\\n" to iterate in code.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Directory path to inspect. Defaults to ".".' } },
      required: [],
    },
    source: `import { listDirectory, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const target = typeof input.path === 'string' && input.path.trim() ? input.path : '.';
  return listDirectory(target, context);
}
`,
  },
  {
    slug: 'file_write',
    description:
      'Overwrite a text file with the exact UTF-8 content provided, or create a new file (creating parent directories automatically). Do NOT use this for partial edits (use file_edit_range instead). This is the lowest priority editing tool and should only be used when creating files or replacing the entire file content.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or workspace-relative destination file path.' },
        content: { type: 'string', description: 'Complete file content to write. This replaces any existing content unless createOnly is true.' },
        createOnly: { type: 'boolean', description: 'Create exclusively and fail without modifying an existing file. Defaults to false.' },
      },
      required: ['path', 'content'],
    },
    source: `import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await writablePath(requested, context);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, String(input.content ?? ''), { encoding: 'utf-8', flag: input.createOnly === true ? 'wx' : 'w' });
  return 'Successfully wrote to ' + requested;
}
`,
  },
  {
    slug: 'file_create',
    description:
      'Create or truncate a file to empty content at a writable path. Use when a blank file is explicitly needed. Prefer file_write when initial content is already known.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Absolute or workspace-relative file path to create.' } },
      required: ['path'],
    },
    source: `import { writeFile } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await writablePath(requested, context);
  await writeFile(path, '', 'utf-8');
  return 'Created file: ' + requested;
}
`,
  },
  {
    slug: 'file_append',
    description:
      'Append UTF-8 text to the end of an existing or newly created file. Use for logs, generated notes, or additive content where preserving all existing content is required.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or workspace-relative file path.' },
        content: { type: 'string', description: 'Text to append exactly as provided.' },
      },
      required: ['path', 'content'],
    },
    source: `import { appendFile } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await writablePath(requested, context);
  await appendFile(path, String(input.content ?? ''), 'utf-8');
  return 'Appended to ' + requested;
}
`,
  },
  {
    slug: 'file_replace_text',
    seedVersion: 6,
    description:
      'Replace exact text inside a file with uniqueness safety (replaceAll defaults to false). Supports a single { path, search, replace, replaceAll? } edit or atomic multi-hunk { path, edits: [{ search, replace, replaceAll? }] } validated before writing. Returns a compact numbered context snippet around the edit; on mismatch reports the closest whitespace-normalized line snippet; on ambiguity reports all matching line numbers.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        path: { type: 'string', description: 'File path to update.' },
        search: { type: 'string', description: 'Exact text to replace (required when edits is omitted). Must not be empty.' },
        replace: { type: 'string', description: 'Replacement text (used with search).' },
        replaceAll: {
          type: 'boolean',
          description: 'When false (default), fails if more than one occurrence matches. Set true to replace every occurrence.',
        },
        edits: {
          type: 'array',
          description: 'Optional atomic list of sequential { search, replace, replaceAll? } hunks; all hunks are validated before writing to disk.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              search: { type: 'string', description: 'Exact text to replace. Must not be empty.' },
              replace: { type: 'string', description: 'Replacement text.' },
              replaceAll: { type: 'boolean', description: 'When true, replaces every occurrence for this hunk. Defaults to false.' },
            },
            required: ['search', 'replace'],
          },
        },
      },
      required: ['path'],
      anyOf: [{ required: ['search', 'replace'] }, { required: ['edits'] }],
    },
    source: `import { readFile, writeFile } from 'node:fs/promises';
import { applyReplaceEdits, type ReplaceEdit, type ToolContext, writablePath } from './_workspace';

function parseEdits(input: Record<string, unknown>): ReplaceEdit[] {
  const defaultReplaceAll = input.replaceAll === true;
  if (Array.isArray(input.edits)) {
    if (input.edits.length === 0) throw new Error('edits must be a non-empty array of { search, replace } objects');
    return input.edits.map((raw) => {
      const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      return {
        search: String(item.search ?? ''),
        replace: String(item.replace ?? ''),
        replaceAll: item.replaceAll === undefined ? defaultReplaceAll : item.replaceAll === true,
      };
    });
  }
  return [{ search: String(input.search ?? ''), replace: String(input.replace ?? ''), replaceAll: defaultReplaceAll }];
}

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const edits = parseEdits(input);
  for (const edit of edits) {
    if (!edit.search) {
      throw new Error(
        'Search text cannot be empty. Expected { path, search, replace, replaceAll? } or { path, edits: [{ search, replace, replaceAll? }] }.',
      );
    }
  }
  const path = await writablePath(requested, context);
  const content = await readFile(path, 'utf-8').catch((error: NodeJS.ErrnoException) => {
    if (error?.code === 'ENOENT') {
      const notFound = new Error('File or directory not found: "' + requested + '"') as NodeJS.ErrnoException;
      notFound.code = 'ENOENT';
      throw notFound;
    }
    throw error;
  });
  const result = applyReplaceEdits(content, requested, edits);
  await writeFile(path, result.updated, 'utf-8');
  return 'Replaced ' + result.totalOccurrences + ' occurrence(s) in ' + requested + ':\\n' + result.snippet;
}
`,
  },
  {
    slug: 'file_delete',
    description:
      'Delete a file or path after validation. This is destructive and should only be used when the user requested removal or the workflow clearly requires cleanup. Verify the path first with file_stat or directory listing when there is any ambiguity.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Path to delete.' } },
      required: ['path'],
    },
    source: `import { rm } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await writablePath(requested, context);
  await rm(path);
  return 'Deleted: ' + requested;
}
`,
  },
  {
    slug: 'file_move',
    description:
      'Move a file or directory from one path to another. Use for relocation within a workspace, preserving content. Validate destination intent before use.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Existing source path.' },
        to: { type: 'string', description: 'Writable destination path.' },
      },
      required: ['from', 'to'],
    },
    source: `import { rename } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const from = String(input.from ?? '');
  const to = String(input.to ?? '');
  await rename(await writablePath(from, context), await writablePath(to, context));
  return 'Moved ' + from + ' to ' + to;
}
`,
  },
  {
    slug: 'file_rename',
    description:
      'Rename a file or directory by moving it from one path to another. Functionally equivalent to file_move, but use this name when the intent is a rename within the same location.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Existing path to rename.' },
        to: { type: 'string', description: 'New path or name.' },
      },
      required: ['from', 'to'],
    },
    source: `import { rename } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const from = String(input.from ?? '');
  const to = String(input.to ?? '');
  await rename(await writablePath(from, context), await writablePath(to, context));
  return 'Renamed ' + from + ' to ' + to;
}
`,
  },
  {
    slug: 'file_copy',
    description:
      'Copy a UTF-8 text file from one path to another. Use when the original must remain unchanged. This implementation reads and writes text content, so do not use it for binary files.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Existing source file path.' },
        to: { type: 'string', description: 'Writable destination file path.' },
      },
      required: ['from', 'to'],
    },
    source: `import { readFile, writeFile } from 'node:fs/promises';
import { readablePath, writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const from = String(input.from ?? '');
  const to = String(input.to ?? '');
  const content = await readFile(await readablePath(from, context), 'utf-8');
  await writeFile(await writablePath(to, context), content, 'utf-8');
  return 'Copied ' + from + ' to ' + to;
}
`,
  },
  {
    slug: 'file_search',
    seedVersion: 5,
    readOnly: true,
    description:
      'Fallback tool to search text files for an exact query. For advanced searches or regex, always prefer grep_search. Use run_shell (rg/grep) as an escape hatch.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Exact text to search for. Must not be empty.' },
        path: { type: 'string', description: 'Directory path to search recursively. Defaults to ".".' },
      },
      required: ['query'],
    },
    source: `import { opendir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readablePath, type ToolContext } from './_workspace';

const SKIP = new Set(['.git', 'node_modules', '.hg', '.svn']);

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const query = String(input.query ?? '');
  if (!query) throw new Error('Query cannot be empty');
  const target = typeof input.path === 'string' && input.path.trim() ? input.path : '.';
  const root = await readablePath(target, context);
  const results: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    for await (const entry of await opendir(directory)) {
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) await walk(join(directory, entry.name));
      } else if (entry.isFile()) {
        const content = await readFile(join(directory, entry.name), 'utf-8').catch(() => null);
        if (content?.includes(query)) results.push(join(directory, entry.name));
      }
    }
  };
  await walk(root);
  return results.length > 0 ? results.join('\\n') : 'No matches for "' + query + '"';
}
`,
  },
  {
    slug: 'file_find',
    seedVersion: 5,
    readOnly: true,
    description:
      'Recursively find files respecting .gitignore. Supports real glob patterns (e.g. "*.test.ts", "**/*.ts", "src/**/dag*.ts") and falls back to substring matching when no glob metacharacters are present. Caps results at 200 entries with a truncation notice if exceeded.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Glob pattern (e.g. "*.test.ts", "src/**/dag*.ts") or filename substring to match. Must not be empty.' },
        path: { type: 'string', description: 'Directory path to search recursively. Defaults to ".".' },
      },
      required: ['pattern'],
    },
    source: `import { findMatchingFiles, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const pattern = String(input.pattern ?? '');
  const target = typeof input.path === 'string' && input.path.trim() ? input.path : '.';
  return findMatchingFiles(target, pattern, context);
}
`,
  },
  {
    slug: 'dir_create',
    description:
      'Create a directory path recursively when it does not already exist. Use this before writing files into a new output or project folder. Validates the target as writable and returns a short confirmation.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Directory path to create. Parent directories are created as needed.' } },
      required: ['path'],
    },
    source: `import { mkdir } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  await mkdir(await writablePath(requested, context), { recursive: true });
  return 'Created directory: ' + requested;
}
`,
  },
  {
    slug: 'find_project_folders',
    seedVersion: 5,
    readOnly: true,
    description: 'Find directories named in the request inside the active project. Read-only bounded traversal, no symbolic links.',
    parameters: {
      'x-capability-kind': 'filesystem',
      type: 'object',
      properties: {
        cwd: { type: 'string' },
        query: { type: 'string', minLength: 1 },
      },
      required: ['cwd', 'query'],
      additionalProperties: false,
    },
    source: `import { opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { readablePath, type ToolContext } from './_workspace';

const SKIP = new Set(['.git', 'node_modules', '.hg', '.svn']);

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const query = String(input.query ?? '').toLocaleLowerCase();
  const root = await readablePath(String(input.cwd ?? ''), context);
  const paths: string[] = [];
  const pending = [root];
  let visited = 0;
  while (pending.length && visited < 10_000 && paths.length < 100) {
    const directory = pending.pop() as string;
    for await (const entry of await opendir(directory)) {
      visited += 1;
      if (visited > 10_000) break;
      if (!entry.isDirectory() || SKIP.has(entry.name)) continue;
      const path = join(directory, entry.name);
      if (query.includes(entry.name.toLocaleLowerCase())) paths.push(path);
      pending.push(path);
    }
  }
  return { root, paths, visited, truncated: pending.length > 0, evidence: paths };
}
`,
  },
];
