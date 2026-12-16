import type { AgentMsgToolCall } from './AgentMsg.helpers';

export type InlineDiffSegment = {
  text: string;
  emphasis: boolean;
};

export type DiffRenderLine = {
  kind: 'context' | 'add' | 'remove';
  text: string;
  segments?: InlineDiffSegment[];
};

export type DiffHunk = {
  lines: DiffRenderLine[];
};

export type FileEditDiffPresentation = {
  filePath: string;
  languageBadge: string;
  languageTone: 'ts' | 'js' | 'css' | 'json' | 'md' | 'py' | 'rs' | 'go' | 'sh' | 'default';
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
  truncated?: boolean;
};

const FILE_EDIT_TOOL_PATTERN =
  /(?:^|[._:/-])(edit_file|write_file|replace_in_file|patch_file|apply_patch|multi_edit|str_replace_editor|edit|write|patch)(?:$|[._:/-])/i;

const MAX_DIFF_LINES = 240;
const MAX_LCS_MATRIX_CELLS = 40_000;

export function inferLanguageBadge(filePath: string): { badge: string; tone: FileEditDiffPresentation['languageTone'] } {
  const lower = filePath.trim().toLowerCase();
  const ext = lower.includes('.') ? (lower.split('.').pop() ?? '') : '';
  switch (ext) {
    case 'ts':
    case 'mts':
    case 'cts':
      return { badge: 'TS', tone: 'ts' };
    case 'tsx':
      return { badge: 'TSX', tone: 'ts' };
    case 'js':
    case 'mjs':
    case 'cjs':
      return { badge: 'JS', tone: 'js' };
    case 'jsx':
      return { badge: 'JSX', tone: 'js' };
    case 'css':
    case 'scss':
    case 'less':
      return { badge: 'CSS', tone: 'css' };
    case 'json':
    case 'jsonc':
      return { badge: 'JSON', tone: 'json' };
    case 'md':
    case 'mdx':
      return { badge: 'MD', tone: 'md' };
    case 'py':
      return { badge: 'PY', tone: 'py' };
    case 'rs':
      return { badge: 'RS', tone: 'rs' };
    case 'go':
      return { badge: 'GO', tone: 'go' };
    case 'sh':
    case 'zsh':
    case 'bash':
      return { badge: 'SH', tone: 'sh' };
    case 'yaml':
    case 'yml':
      return { badge: 'YAML', tone: 'json' };
    case 'sql':
      return { badge: 'SQL', tone: 'ts' };
    case 'html':
      return { badge: 'HTML', tone: 'md' };
    default:
      return { badge: 'FILE', tone: 'default' };
  }
}

/**
 * Computes token-level inline emphasis segments between a removed and added line
 * so changed identifiers/fragments highlight sharply like Zed's diff editor.
 */
export function computeInlineDiffSegments(
  removedText: string,
  addedText: string,
): {
  removed: InlineDiffSegment[];
  added: InlineDiffSegment[];
} {
  if (!removedText || !addedText) {
    return {
      removed: removedText ? [{ text: removedText, emphasis: true }] : [],
      added: addedText ? [{ text: addedText, emphasis: true }] : [],
    };
  }

  let prefixLen = 0;
  const minLen = Math.min(removedText.length, addedText.length);
  while (prefixLen < minLen && removedText[prefixLen] === addedText[prefixLen]) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  while (suffixLen < minLen - prefixLen && removedText[removedText.length - 1 - suffixLen] === addedText[addedText.length - 1 - suffixLen]) {
    suffixLen += 1;
  }

  // If the lines share almost nothing meaningful, highlight the entire line softly without noisy intra-line boxes.
  const sharedRatio = (prefixLen + suffixLen) / Math.max(removedText.length, addedText.length);
  if (sharedRatio < 0.25) {
    return {
      removed: [{ text: removedText, emphasis: false }],
      added: [{ text: addedText, emphasis: false }],
    };
  }

  const buildSegments = (full: string): InlineDiffSegment[] => {
    const out: InlineDiffSegment[] = [];
    const prefix = full.slice(0, prefixLen);
    const middle = full.slice(prefixLen, full.length - suffixLen);
    const suffix = suffixLen > 0 ? full.slice(full.length - suffixLen) : '';
    if (prefix) out.push({ text: prefix, emphasis: false });
    if (middle) out.push({ text: middle, emphasis: true });
    if (suffix) out.push({ text: suffix, emphasis: false });
    return out;
  };

  return {
    removed: buildSegments(removedText),
    added: buildSegments(addedText),
  };
}

function attachInlineEmphasis(lines: DiffRenderLine[]): DiffRenderLine[] {
  const result = lines.map((line) => ({ ...line }));
  let i = 0;
  while (i < result.length) {
    if (result[i].kind !== 'remove') {
      i += 1;
      continue;
    }
    const removeStart = i;
    while (i < result.length && result[i].kind === 'remove') i += 1;
    const addStart = i;
    while (i < result.length && result[i].kind === 'add') i += 1;
    const removeCount = addStart - removeStart;
    const addCount = i - addStart;
    const pairCount = Math.min(removeCount, addCount);
    for (let offset = 0; offset < pairCount; offset += 1) {
      const rem = result[removeStart + offset];
      const add = result[addStart + offset];
      const inline = computeInlineDiffSegments(rem.text, add.text);
      rem.segments = inline.removed;
      add.segments = inline.added;
    }
  }
  return result;
}

/**
 * Computes line-level diff between `oldText` and `newText` using LCS (with a safe fallback for huge blocks).
 */
export function diffLineBlocks(oldText: string, newText: string): DiffRenderLine[] {
  const oldLines = oldText.length === 0 ? [] : oldText.split(/\r?\n/);
  const newLines = newText.length === 0 ? [] : newText.split(/\r?\n/);

  if (oldLines.length === 0) {
    return newLines.map((text) => ({ kind: 'add', text }));
  }
  if (newLines.length === 0) {
    return oldLines.map((text) => ({ kind: 'remove', text }));
  }

  if (oldLines.length * newLines.length > MAX_LCS_MATRIX_CELLS) {
    return attachInlineEmphasis([
      ...oldLines.map((text): DiffRenderLine => ({ kind: 'remove', text })),
      ...newLines.map((text): DiffRenderLine => ({ kind: 'add', text })),
    ]);
  }

  const m = oldLines.length;
  const n = newLines.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const raw: DiffRenderLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      raw.push({ kind: 'context', text: oldLines[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ kind: 'remove', text: oldLines[i] });
      i += 1;
    } else {
      raw.push({ kind: 'add', text: newLines[j] });
      j += 1;
    }
  }
  while (i < m) {
    raw.push({ kind: 'remove', text: oldLines[i] });
    i += 1;
  }
  while (j < n) {
    raw.push({ kind: 'add', text: newLines[j] });
    j += 1;
  }

  return attachInlineEmphasis(raw);
}

/**
 * Parses a standard unified diff string into hunks with inline emphasis.
 */
export function parseUnifiedDiffText(patch: string): { filePath?: string; hunks: DiffHunk[] } {
  const hunks: DiffHunk[] = [];
  let current: DiffRenderLine[] = [];
  let filePath: string | undefined;

  const flush = () => {
    if (current.length > 0) {
      hunks.push({ lines: attachInlineEmphasis(current) });
      current = [];
    }
  };

  for (const rawLine of patch.split(/\r?\n/)) {
    if (rawLine.startsWith('+++ ')) {
      const candidate = rawLine.slice(4).trim().replace(/^b\//, '');
      if (candidate && candidate !== '/dev/null') filePath = candidate;
      continue;
    }
    if (rawLine.startsWith('--- ') || rawLine.startsWith('diff --git ') || rawLine.startsWith('index ')) {
      continue;
    }
    if (rawLine.startsWith('@@')) {
      flush();
      continue;
    }
    if (rawLine.startsWith('+')) {
      current.push({ kind: 'add', text: rawLine.slice(1) });
      continue;
    }
    if (rawLine.startsWith('-')) {
      current.push({ kind: 'remove', text: rawLine.slice(1) });
      continue;
    }
    if (rawLine.startsWith(' ')) {
      current.push({ kind: 'context', text: rawLine.slice(1) });
      continue;
    }
    if (current.length > 0 && rawLine.length > 0 && !rawLine.startsWith('\\')) {
      current.push({ kind: 'context', text: rawLine });
    }
  }
  flush();

  return { filePath, hunks };
}

function readStringField(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

function readAllowEmptyStringField(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string') return value;
  }
  return undefined;
}

function tryParseJsonRecord(raw: string | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function normalizeDisplayPath(filePath: string): string {
  const trimmed = filePath.trim();
  // Trim absolute workspace prefix when a recognizable repo segment (`src/`, `test/`, `packages/`, `apps/`) exists.
  const match = /(?:^|\/)((?:src|test|tests|packages|apps|scripts|docs|\.agents)\/.+)$/.exec(trimmed);
  return match ? match[1] : trimmed;
}

function finalizePresentation(filePath: string, rawHunks: DiffHunk[]): FileEditDiffPresentation | null {
  const nonEmptyHunks = rawHunks.filter((hunk) => hunk.lines.length > 0);
  if (nonEmptyHunks.length === 0) return null;

  let additions = 0;
  let deletions = 0;
  let remainingLines = MAX_DIFF_LINES;
  let truncated = false;
  const boundedHunks: DiffHunk[] = [];

  for (const hunk of nonEmptyHunks) {
    for (const line of hunk.lines) {
      if (line.kind === 'add') additions += 1;
      else if (line.kind === 'remove') deletions += 1;
    }
    if (remainingLines <= 0) {
      truncated = true;
      continue;
    }
    if (hunk.lines.length <= remainingLines) {
      boundedHunks.push(hunk);
      remainingLines -= hunk.lines.length;
    } else {
      boundedHunks.push({ lines: hunk.lines.slice(0, remainingLines) });
      remainingLines = 0;
      truncated = true;
    }
  }

  const displayPath = normalizeDisplayPath(filePath);
  const { badge, tone } = inferLanguageBadge(displayPath);
  return {
    filePath: displayPath,
    languageBadge: badge,
    languageTone: tone,
    hunks: boundedHunks,
    additions,
    deletions,
    truncated,
  };
}

/**
 * Extracts a Zed-style file edit diff presentation from a tool call when the tool
 * represents a file edit/patch/write operation with structured diff or before/after content.
 */
export function extractFileEditDiffPresentation(toolCall: AgentMsgToolCall): FileEditDiffPresentation | null {
  const isEditTool = toolCall.acpKind === 'edit' || FILE_EDIT_TOOL_PATTERN.test(toolCall.name);
  const input = tryParseJsonRecord(toolCall.input);
  const output = tryParseJsonRecord(toolCall.out);

  if (!isEditTool && !input?.edits && !input?.diff && !input?.patch && !output?.diff) {
    return null;
  }

  const pathFromInput = input ? readStringField(input, ['Path', 'path', 'file_path', 'filePath', 'target_file', 'filename']) : undefined;
  const pathFromOutput = output ? readStringField(output, ['Path', 'path', 'file_path', 'filePath']) : undefined;
  const filePath = pathFromInput ?? pathFromOutput;

  // 1. Unified diff string in input (`diff` / `patch`) or output (`diff` / `patch`)
  const unifiedSource = (input ? readStringField(input, ['diff', 'patch']) : undefined) ?? (output ? readStringField(output, ['diff', 'patch']) : undefined);
  if (unifiedSource && (unifiedSource.includes('@@') || unifiedSource.includes('\n+') || unifiedSource.includes('\n-'))) {
    const parsed = parseUnifiedDiffText(unifiedSource);
    const resolvedPath = filePath ?? parsed.filePath;
    if (resolvedPath && parsed.hunks.length > 0) {
      return finalizePresentation(resolvedPath, parsed.hunks);
    }
  }

  if (!input || !filePath) return null;

  // 2. Multi-hunk edits array (`Edits` / `edits`)
  const editsRaw = Array.isArray(input.Edits) ? input.Edits : Array.isArray(input.edits) ? input.edits : null;
  if (editsRaw && editsRaw.length > 0) {
    const hunks: DiffHunk[] = [];
    for (const item of editsRaw) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      const oldText = readAllowEmptyStringField(entry, ['Target', 'target', 'old_string', 'oldString', 'oldText', 'search', 'before']);
      const newText = readAllowEmptyStringField(entry, ['Replacement', 'replacement', 'new_string', 'newString', 'newText', 'replace', 'after']);
      if (oldText !== undefined && newText !== undefined) {
        hunks.push({ lines: diffLineBlocks(oldText, newText) });
      }
    }
    if (hunks.length > 0) return finalizePresentation(filePath, hunks);
  }

  // 3. Single edit pair (`Target`/`Replacement`, `old_string`/`new_string`, etc.)
  const oldText = readAllowEmptyStringField(input, ['Target', 'target', 'old_string', 'oldString', 'oldText', 'before']);
  const newText = readAllowEmptyStringField(input, ['Replacement', 'replacement', 'new_string', 'newString', 'newText', 'after']);
  if (oldText !== undefined && newText !== undefined) {
    return finalizePresentation(filePath, [{ lines: diffLineBlocks(oldText, newText) }]);
  }

  // 4. Full file write (`Content` / `content`) when tool is a write/edit tool
  const writtenContent = readAllowEmptyStringField(input, ['Content', 'content']);
  if (writtenContent !== undefined && isEditTool) {
    return finalizePresentation(filePath, [{ lines: diffLineBlocks('', writtenContent) }]);
  }

  return null;
}
