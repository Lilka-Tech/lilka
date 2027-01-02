import type { AgentMsgPart, AgentMsgToolCall } from './AgentMsg.helpers';
import { extractExplorationDossierPresentation } from './exploration-dossier.helpers';
import { extractFileEditDiffPresentation } from './file-edit-diff.helpers';
import { parseInlineDelegationMarker } from './InlineDelegationCard';
import { parseSecretRequestRenderMarker } from './secret-request.helpers';

export type ToolActionCategory = 'read' | 'edit' | 'shell' | 'search' | 'web' | 'agent' | 'tool';

const READ_PATTERN = /(?:^|[._:/-])(read_file|view_file|read|cat|open_file|list_dir|ls|find_by_name)(?:$|[._:/-])/i;
const EDIT_PATTERN = /(?:^|[._:/-])(edit_file|write_file|replace_in_file|patch_file|apply_patch|multi_edit|str_replace|edit|write|patch)(?:$|[._:/-])/i;
const SHELL_PATTERN = /(?:^|[._:/-])(run_command|run_terminal_cmd|shell|bash|exec|terminal|command|code_mode_execute)(?:$|[._:/-])/i;
const SEARCH_PATTERN = /(?:^|[._:/-])(grep|grep_search|search|search_files|find|ripgrep|glob)(?:$|[._:/-])/i;
const WEB_PATTERN = /(?:^|[._:/-])(fetch|web_search|search_web|read_url|http|browser)(?:$|[._:/-])/i;
const AGENT_PATTERN = /(?:^|[._:/-])(subagent|delegate|invoke_subagent|send_message|ask_question)(?:$|[._:/-])/i;

function parseJsonObject(raw: string | undefined): Record<string, unknown> | null {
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

function firstString(record: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }
  return null;
}

function compactPath(rawPath: string): string {
  const normalized = rawPath.trim().replace(/\\/g, '/');
  const repoMatch = /(?:^|\/)((?:src|test|tests|packages|apps|scripts|docs|\.agents)\/.+)$/.exec(normalized);
  const candidate = repoMatch ? repoMatch[1] : normalized;
  const segments = candidate.split('/').filter(Boolean);
  if (segments.length <= 3) return candidate;
  return `…/${segments.slice(-2).join('/')}`;
}

function compactOneLine(value: string, maxLength = 68): string {
  const single = value.replace(/\s+/g, ' ').trim();
  if (single.length <= maxLength) return single;
  return `${single.slice(0, maxLength - 1)}…`;
}

export function isPromotedFileEditPart(part: AgentMsgPart): boolean {
  if (part.type !== 'tool-call') return false;
  return extractFileEditDiffPresentation(part.toolCall) !== null;
}

export function isPromotedSecretRequestPart(part: AgentMsgPart): boolean {
  if (part.type !== 'tool-call') return false;
  return parseSecretRequestRenderMarker(part.toolCall.out) !== null;
}

export function isPromotedExplorationDossierPart(part: AgentMsgPart): boolean {
  if (part.type !== 'tool-call') return false;
  return extractExplorationDossierPresentation(part.toolCall) !== null;
}

export function isPromotedInlineDelegationPart(part: AgentMsgPart): boolean {
  if (part.type !== 'tool-call') return false;
  return parseInlineDelegationMarker(part.toolCall.out) !== null;
}

export function classifyToolAction(toolCall: AgentMsgToolCall): {
  category: ToolActionCategory;
  target: string | null;
} {
  const name = toolCall.name.trim();
  const kind = (toolCall.acpKind ?? '').trim().toLowerCase();

  let category: ToolActionCategory = 'tool';
  if (kind === 'edit' || EDIT_PATTERN.test(name)) category = 'edit';
  else if (kind === 'execute' || kind === 'command' || kind === 'shell' || SHELL_PATTERN.test(name)) category = 'shell';
  else if (kind === 'read' || READ_PATTERN.test(name)) category = 'read';
  else if (kind === 'search' || SEARCH_PATTERN.test(name)) category = 'search';
  else if (kind === 'fetch' || WEB_PATTERN.test(name)) category = 'web';
  else if (AGENT_PATTERN.test(name)) category = 'agent';

  const input = parseJsonObject(toolCall.input);
  if (!input) {
    return { category, target: null };
  }

  if (category === 'read' || category === 'edit') {
    const filePath = firstString(input, ['Path', 'path', 'file_path', 'filePath', 'target_file', 'filename', 'AbsolutePath', 'SearchDirectory']);
    if (!filePath) return { category, target: null };
    const startLine = typeof input.startLine === 'number' ? input.startLine : typeof input.StartLine === 'number' ? input.StartLine : null;
    const endLine = typeof input.endLine === 'number' ? input.endLine : typeof input.EndLine === 'number' ? input.EndLine : null;
    const lineSuffix = startLine !== null ? (endLine !== null && endLine !== startLine ? ` (L${startLine}–${endLine})` : ` (L${startLine})`) : '';
    return { category, target: `${compactPath(filePath)}${lineSuffix}` };
  }

  if (category === 'shell') {
    const cmd = firstString(input, ['command', 'CommandLine', 'cmd', 'script']);
    return { category, target: cmd ? compactOneLine(cmd, 72) : null };
  }

  if (category === 'search') {
    const query = firstString(input, ['query', 'Query', 'pattern', 'Pattern', 'search']);
    const dir = firstString(input, ['path', 'SearchPath', 'directory']);
    if (query && dir) return { category, target: `"${compactOneLine(query, 36)}" · ${compactPath(dir)}` };
    if (query) return { category, target: `"${compactOneLine(query, 56)}"` };
    return { category, target: dir ? compactPath(dir) : null };
  }

  if (category === 'web') {
    const url = firstString(input, ['url', 'Url', 'query']);
    return { category, target: url ? compactOneLine(url, 64) : null };
  }

  const genericTarget = firstString(input, ['path', 'Path', 'endpoint', 'command', 'query', 'name', 'title']);
  return { category, target: genericTarget ? compactOneLine(genericTarget, 60) : null };
}

export type ActivitySegmentStats = {
  readCount: number;
  editCount: number;
  shellCount: number;
  searchCount: number;
  webCount: number;
  otherToolCount: number;
  hasReasoning: boolean;
  errorCount: number;
  totalTools: number;
};

export function summarizeActivitySegment(parts: readonly AgentMsgPart[]): ActivitySegmentStats {
  const stats: ActivitySegmentStats = {
    readCount: 0,
    editCount: 0,
    shellCount: 0,
    searchCount: 0,
    webCount: 0,
    otherToolCount: 0,
    hasReasoning: false,
    errorCount: 0,
    totalTools: 0,
  };

  for (const part of parts) {
    if (part.type === 'reasoning') {
      stats.hasReasoning = true;
      continue;
    }
    if (part.type === 'tool-call') {
      stats.totalTools += 1;
      if (part.toolCall.status === 'error' || part.toolCall.status === 'denied' || part.toolCall.errorMessage) {
        stats.errorCount += 1;
      }
      const { category } = classifyToolAction(part.toolCall);
      if (category === 'read') stats.readCount += 1;
      else if (category === 'edit') stats.editCount += 1;
      else if (category === 'shell') stats.shellCount += 1;
      else if (category === 'search') stats.searchCount += 1;
      else if (category === 'web') stats.webCount += 1;
      else stats.otherToolCount += 1;
    }
  }

  return stats;
}

export function isInternalTelemetryPart(part: AgentMsgPart): boolean {
  if (part.type !== 'activity') return false;
  return (part.activity.kind === 'cognitive-operation' || part.activity.kind === 'action-surface') && part.activity.status !== 'error';
}
