import type { ToolGroupSummary, ToolParametersSchema, ToolSearchFormat, ToolSearchResult } from '../types/tool.types';
import { MCP_TOOL_GROUP } from '../types/tool.types';

export type { ToolGroupSummary, ToolSearchFormat } from '../types/tool.types';
export type ToolSearchMode = 'auto' | 'text' | 'regex';
export type ToolSearchMatchMode = 'catalog' | 'names' | 'specific' | 'broad' | 'relaxed' | 'regex' | 'invalid_regex';

export type ToolListOptions = {
  group?: string;
  query?: string;
  limit?: number;
  offset?: number;
  format?: ToolSearchFormat;
  includeSchema?: boolean;
  maxBytes?: number;
};

export type ToolListGroupsOutcome = {
  groups: ToolGroupSummary[];
  totalGroups: number;
  totalTools: number;
  offset: number;
  hasMore: boolean;
  nextOffset?: number;
  matchMode: 'groups';
};

export type ToolListGroupToolsOutcome = {
  group: string;
  tools: ToolSearchResult[];
  total: number;
  offset: number;
  hasMore: boolean;
  nextOffset?: number;
  matchMode: ToolSearchMatchMode;
  error?: string;
};

export type ToolListOutcome = ToolListGroupsOutcome | ToolListGroupToolsOutcome;

export type ToolSearchOptions = {
  mode?: ToolSearchMode;
  group?: string;
  limit?: number;
  offset?: number;
  names?: readonly string[];
  format?: ToolSearchFormat;
  includeSchema?: boolean;
  maxBytes?: number;
};

export type ToolSearchOutcome = {
  tools: ToolSearchResult[];
  total: number;
  offset: number;
  hasMore: boolean;
  nextOffset?: number;
  groups?: Record<string, number>;
  matchMode: ToolSearchMatchMode;
  error?: string;
};

export type SearchableToolCandidate = {
  name: string;
  description: string;
  group: string;
  parametersSchema: ToolParametersSchema;
  tags?: readonly string[];
  aliases?: readonly string[];
  mcpServer?: string;
  sourceName?: string;
};

export type ParsedSearchDirectives = {
  group?: string;
  tags: string[];
  name?: string;
  mcp?: string;
};

export type ParsedSearchQuery = {
  query?: string;
  resolvedMode: 'text' | 'regex';
  isListAll: boolean;
  filters: ParsedSearchDirectives;
};

type TagToken = {
  full: string;
  words: string[];
};

type ToolSearchDocument = {
  candidate: SearchableToolCandidate;
  isMcp: boolean;
  rawName: string;
  rawDescription: string;
  rawExactNames: string[];
  name: string;
  nameWords: string[];
  exactNames: string[];
  exactNameWords: string[];
  group: string;
  groupWords: string[];
  mcpServer: string;
  tags: string[];
  tagEntries: TagToken[];
  toolTagEntries: TagToken[];
  groupTagEntries: TagToken[];
  requiredArguments: string[];
  context: string;
  contextWords: string[];
};

type RegexValidationResult = {
  regex?: RegExp;
  code?: 'INVALID_SEARCH_REGEX' | 'SEARCH_QUERY_TOO_COMPLEX';
  error?: string;
};

export const DEFAULT_SEARCH_LIMIT = 20;
export const MAX_SEARCH_LIMIT = 100;
export const DEFAULT_SEARCH_MAX_BYTES = 48 * 1024;
const MAX_REGEX_LENGTH = 128;
const MAX_COMPACT_SCHEMA_DEPTH = 5;
const MAX_TS_TYPE_DEPTH = 4;
const MAX_REF_INLINE_BYTES = 512;
const MAX_SAFE_INT_BOUND = 9007199254740991;
const VALID_JS_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export const GROUP_DESCRIPTIONS: ReadonlyMap<string, string> = new Map<string, string>([
  ['harness-control', 'Configure and manage Lilka Lines, stations, agents, hook packs, MCP servers, skills, triggers, commands, and schedules.'],
  ['workspace', 'Run Lines, track tasks and comments, manage projects, models, conversations, knowledge, memory, and workspace validation.'],
  ['filesystem', 'Read, write, search, diff, copy, move, and manage local workspace files and directories.'],
  ['code', 'Search code with grep and AST patterns, edit line ranges or AST nodes, inspect symbols/project structure, and run JS or Python snippets.'],
  ['shell', 'Execute shell commands and standard CLI utilities in the active workspace.'],
  ['git', 'Inspect repository status, diffs, and logs, commit changes, and manage branches, stashes, tags, and remotes.'],
  ['lsp', 'Query language server diagnostics, definitions, references, and document formatting.'],
  ['skills', 'Search, read, and run manifest-declared scripts from skills attached to the agent.'],
  ['ai', 'Delegate work to subagents, check background processes, and run audio or video transcription.'],
  ['system', 'General utilities including HTTP requests, web search and fetch, math evaluation, JSON parsing, and text filtering.'],
  [
    'work_browser',
    'Automate the project-scoped Lilka Work Browser: tabs, navigation, DOM snapshots, interactions, cookies, network capture, and WebMCP tools.',
  ],
  ['office', 'Read and write spreadsheets and office documents.'],
  ['mcp', 'External tools exposed by MCP servers attached to this agent.'],
  ['decisions', 'Deterministic classification, predicate evaluation, scoring, and batch ranking primitives.'],
  ['semantic', 'Generate text embeddings and rank items by semantic similarity.'],
  ['media-image', 'Generate, edit, analyze, describe, and compare images.'],
  ['media-audio', 'Generate speech or audio and analyze audio files.'],
  ['media-video', 'Generate and analyze video clips.'],
  ['ambient-capture', 'Read-only access to project meeting transcripts/notes and annotated screen capture bundles.'],
  ['user_hooks', 'Manage user-level lifecycle hooks.'],
  ['git_workspace', 'Read, edit, search, run commands, and manage branches in remote git workspaces without a local checkout.'],
]);

const GROUP_PRIORITY = new Map<string, number>([
  ['harness-control', 10],
  ['workspace', 15],
  ['filesystem', 20],
  ['code', 30],
  ['shell', 40],
  ['git', 50],
  ['lsp', 70],
  ['skills', 80],
  ['code_mode', 85],
  ['ai', 90],
  ['system', 95],
  ['work_browser', 100],
  ['office', 110],
  ['decisions', 115],
  ['semantic', 118],
  ['media-image', 120],
  ['media-audio', 125],
  ['media-video', 130],
  ['ambient-capture', 132],
  ['user_hooks', 135],
  ['git_workspace', 140],
]);

const LEGACY_HOOK_TOOL_NAMES = new Set([
  'list_hooks',
  'validate_hook_draft',
  'create_hook',
  'update_hook',
  'delete_hook',
  'preview_effective_hooks',
  'simulate_hook_draft',
  'inspect_hook_executions',
  'hook_migration_diagnostics',
]);

const CORE_CATALOG_TOOL_NAMES = new Set([
  // filesystem
  'file_read',
  'file_read_range',
  'file_write',
  'file_replace_text',
  'file_list',
  'file_search',
  'file_find',
  'file_diff',
  'dir_list',
  // code
  'grep_search',
  'file_edit_range',
  'ast_edit',
  'ast_grep',
  'project_structure',
  'extract_symbols',
  'run_js',
  'run_python',
  // shell
  'run_shell',
  'shell_grep',
  'shell_find',
  'shell_ls',
  // git
  'git_status',
  'git_diff',
  'git_log',
  'git_commit',
  'git_branch_list',
  'git_branch_create',
  // harness-control
  'list_lines',
  'get_line',
  'create_line',
  'create_line_workflow',
  'update_line',
  'list_stations',
  'create_station',
  'list_agents',
  'create_agent',
  'list_assignable_tools',
  // workspace
  'create_task',
  'get_task',
  'list_tasks',
  'run_validation',
]);

const SECONDARY_CATALOG_TOOL_NAMES = new Set(['add_knowledge_source', 'cloud_admin', 'webhook_admin', 'managed_secret_admin']);

const LIST_ALL_QUERIES = new Set(['', '*', '.*', '.+']);
const REGEX_META_PATTERN = /[|()[\]^$*+?{}\\]/;
const UNSAFE_REGEX_PATTERN = /\([^)]*[+*][^)]*\)[+*{]|\([^)]*\{[^}]*\}[^)]*\)[+*{]|\[[^\]]*\][+*][+*{]|[+*?]\s*[+*?{]/;
const DIRECTIVE_PATTERN = /(?:^|\s)(group|pack|tag|name|mcp):([^\s]+)/gi;
const MCP_DOUBLE_UNDERSCORE_PATTERN = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/i;

const STOP_WORDS = new Set([
  // English
  'a',
  'an',
  'the',
  'for',
  'of',
  'to',
  'in',
  'on',
  'at',
  'by',
  'with',
  'from',
  'and',
  'or',
  // Portuguese
  'o',
  'os',
  'as',
  'um',
  'uma',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'para',
  'por',
  'com',
  'e',
  'ou',
]);

const CURATED_TOOL_TAGS = new Map<string, readonly string[]>([
  ['file_read', ['file', 'read', 'cat', 'view', 'open', 'fs', 'filesystem']],
  ['file_read_range', ['file', 'read', 'range', 'lines', 'slice', 'view', 'fs', 'filesystem']],
  ['file_write', ['file', 'write', 'create', 'save', 'fs', 'filesystem']],
  ['file_edit_range', ['file', 'edit', 'patch', 'range', 'lines', 'modify', 'code', 'fs', 'filesystem']],
  ['file_replace_text', ['file', 'edit', 'patch', 'modify', 'replace', 'update', 'fs', 'filesystem']],
  ['file_delete', ['file', 'delete', 'remove', 'rm', 'fs', 'filesystem']],
  ['file_diff', ['file', 'diff', 'compare', 'patch', 'changes', 'fs', 'filesystem']],
  ['file_list', ['file', 'dir', 'directory', 'list', 'ls', 'folder', 'fs', 'filesystem']],
  ['file_search', ['file', 'search', 'find', 'grep', 'text', 'content', 'fs', 'filesystem']],
  ['dir_list', ['dir', 'directory', 'list', 'ls', 'folder', 'fs', 'filesystem']],
  ['file_find', ['search', 'find', 'glob', 'files', 'pattern', 'fs', 'filesystem']],
  ['shell_find', ['search', 'find', 'glob', 'files', 'pattern', 'shell']],
  ['grep_search', ['search', 'find', 'grep', 'regex', 'ripgrep', 'rg', 'code', 'text']],
  ['ast_grep', ['search', 'find', 'ast', 'syntax', 'pattern', 'code', 'refactor']],
  ['ast_edit', ['edit', 'ast', 'refactor', 'rewrite', 'codemod', 'code', 'patch']],
  ['extract_symbols', ['code', 'symbols', 'outline', 'definitions', 'ast']],
  ['class_diagram', ['code', 'diagram', 'uml', 'architecture', 'classes']],
  ['project_structure', ['code', 'tree', 'structure', 'layout', 'files', 'overview']],
  ['run_shell', ['shell', 'bash', 'terminal', 'command', 'exec', 'cli', 'zsh', 'system']],
  ['run_js', ['javascript', 'js', 'node', 'bun', 'script', 'eval', 'code']],
  ['run_python', ['python', 'py', 'script', 'eval', 'code']],
  ['http_request', ['http', 'fetch', 'api', 'rest', 'curl', 'request', 'network']],
  ['web_fetch', ['web', 'fetch', 'url', 'http', 'scrape', 'page', 'html']],
  ['web_search', ['web', 'search', 'internet', 'browse', 'query', 'lookup']],
  ['json_parse', ['json', 'parse', 'format', 'data']],
  ['calculate', ['math', 'calc', 'expression', 'compute', 'arithmetic']],
  ['list_lines', ['line', 'lines', 'workflow', 'agency', 'agencies', 'pipeline', 'list']],
  ['get_line', ['line', 'workflow', 'agency', 'pipeline', 'get', 'inspect']],
  ['create_line', ['line', 'workflow', 'agency', 'station', 'pipeline', 'quality_gate', 'orchestration']],
  ['create_line_workflow', ['line', 'lines', 'workflow', 'agency', 'pipeline', 'station', 'quality_gate', 'agent', 'create', 'bootstrap']],
  ['update_line', ['line', 'workflow', 'agency', 'station', 'pipeline', 'quality_gate']],
  ['list_assignable_tools', ['tool', 'tools', 'agent', 'assign', 'list', 'catalog']],
  ['list_stations', ['line', 'workflow', 'agency', 'station', 'stations', 'step', 'steps', 'list']],
  ['create_station', ['line', 'workflow', 'agency', 'station', 'pipeline', 'quality_gate', 'step']],
  ['update_station', ['line', 'workflow', 'agency', 'station', 'pipeline', 'quality_gate', 'step', 'update']],
  ['create_task', ['line', 'workflow', 'agency', 'task', 'pipeline', 'job', 'run', 'execute', 'wait', 'subagent']],
  ['get_task', ['line', 'workflow', 'agency', 'task', 'status', 'inspect', 'result']],
  ['list_tasks', ['line', 'workflow', 'agency', 'task', 'tasks', 'history', 'list']],
  ['list_tasks_by_line', ['line', 'workflow', 'agency', 'task', 'tasks', 'filter', 'list']],
  ['wait_for_task', ['line', 'workflow', 'agency', 'task', 'wait', 'poll', 'status']],
  ['list_task_comments', ['line', 'task', 'comments', 'review', 'feedback', 'list']],
  ['post_task_comments', ['line', 'task', 'comment', 'comments', 'review', 'feedback', 'post']],
  ['create_agent', ['agent', 'persona', 'assistant', 'workspace', 'create']],
  ['update_agent', ['agent', 'persona', 'assistant', 'workspace', 'update']],
  ['list_agents', ['agent', 'persona', 'assistant', 'workspace', 'list']],
  ['search_skills', ['skill', 'skills', 'guide', 'instructions', 'find', 'search']],
  ['read_skill', ['skill', 'skills', 'guide', 'instructions', 'read', 'open']],
  ['execute_skill_script', ['skill', 'skills', 'script', 'run', 'exec']],
  ['list_skills', ['skill', 'skills', 'list', 'catalog']],
  ['git_status', ['git', 'vcs', 'status', 'diff', 'repo', 'changes']],
  ['git_diff', ['git', 'vcs', 'diff', 'patch', 'changes']],
  ['git_commit', ['git', 'vcs', 'commit', 'save', 'history']],
  ['git_log', ['git', 'vcs', 'log', 'history', 'commits']],
  ['git_branch_list', ['git', 'vcs', 'branch', 'branches', 'list']],
  ['git_branch_create', ['git', 'vcs', 'branch', 'create', 'checkout']],
  ['git_branch_checkout', ['git', 'vcs', 'branch', 'checkout', 'switch']],
  ['git_branch_delete', ['git', 'vcs', 'branch', 'delete', 'remove']],
  ['git_branch_merge', ['git', 'vcs', 'branch', 'merge']],
  ['git_reset_hard', ['git', 'vcs', 'reset', 'revert', 'hard']],
  ['spawn_subagent', ['subagent', 'delegate', 'worker', 'spawn', 'parallel']],
  ['spawn_subagent_team', ['subagent', 'team', 'delegate', 'workers', 'swarm', 'parallel']],
  ['message_subagent', ['subagent', 'message', 'communicate', 'delegate']],
  ['ask_parent', ['subagent', 'parent', 'question', 'escalate']],
  ['submit_result', ['subagent', 'result', 'finish', 'return']],
  ['run_validation', ['validate', 'test', 'check', 'verify', 'lint', 'quality']],
  ['request_secrets', ['secret', 'secrets', 'credential', 'env', 'vault']],
  ['request_user_config', ['config', 'configuration', 'settings', 'prompt', 'input']],
  ['render_html', ['html', 'render', 'ui', 'preview', 'visual']],
]);

const CURATED_GROUP_TAGS = new Map<string, readonly string[]>([
  ['filesystem', ['file', 'fs', 'disk', 'path', 'directory']],
  ['shell', ['shell', 'bash', 'terminal', 'command', 'exec']],
  ['git', ['git', 'vcs', 'repository', 'version_control']],
  ['git_workspace', ['git_workspace', 'remote', 'branch', 'worktree']],
  ['code', ['code', 'source', 'ast', 'refactor', 'symbols']],
  ['code_mode', ['code_mode', 'codemode', 'execute', 'batch', 'orchestrate', 'script']],
  ['lsp', ['lsp', 'language_server', 'diagnostics', 'references', 'definition', 'hover']],
  ['office', ['office', 'document', 'docx', 'xlsx', 'pptx', 'pdf', 'spreadsheet', 'presentation']],
  ['work_browser', ['browser', 'web', 'page', 'dom', 'click', 'navigate', 'screenshot', 'playwright']],
  ['skills', ['skill', 'skills', 'playbook', 'instructions']],
  ['workspace', ['workspace', 'project', 'management', 'admin', 'tasks']],
  ['harness-control', ['harness', 'control', 'workflow', 'orchestration', 'configuration']],
  ['mcp', ['mcp', 'server', 'external', 'integration']],
  ['ai', ['ai', 'model', 'media', 'subagent', 'background']],
  ['system', ['system', 'utility', 'web', 'http', 'math', 'json']],
  ['decisions', ['decision', 'decisions', 'classify', 'predicate', 'score', 'choice']],
  ['semantic', ['semantic', 'embedding', 'vector', 'similarity', 'search']],
  ['media-audio', ['audio', 'speech', 'tts', 'transcribe', 'sound', 'media']],
  ['media-image', ['image', 'vision', 'picture', 'screenshot', 'draw', 'media']],
  ['media-video', ['video', 'media', 'transcribe', 'clip']],
  ['ambient-capture', ['meeting', 'meetings', 'transcript', 'notes', 'capture', 'annotate', 'recording', 'dictation']],
  ['user_hooks', ['hook', 'hooks', 'user', 'lifecycle']],
]);

export function singular(term: string): string {
  const value = String(term || '');
  if (value.length > 4 && value.endsWith('ies')) return `${value.slice(0, -3)}y`;
  if (value.length > 3 && value.endsWith('s') && !/(?:ss|us|is)$/.test(value)) return value.slice(0, -1);
  return value;
}

export function normalizeSearchText(value: string): string {
  return String(value ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenizeSearchQuery(value: string): string[] {
  const all = normalizeSearchText(value).split(' ').filter(Boolean);
  const filtered = all.filter((token) => !STOP_WORDS.has(token));
  return filtered.length > 0 ? filtered : all;
}

export function validateSearchRegex(source: string): RegexValidationResult {
  if (typeof source !== 'string' || !source) {
    return { code: 'INVALID_SEARCH_REGEX', error: 'Regex pattern must be a non-empty string' };
  }
  if (source.length > MAX_REGEX_LENGTH) {
    return { code: 'SEARCH_QUERY_TOO_COMPLEX', error: `Regex pattern exceeds max length (${MAX_REGEX_LENGTH})` };
  }
  if (UNSAFE_REGEX_PATTERN.test(source)) {
    return { code: 'SEARCH_QUERY_TOO_COMPLEX', error: 'Regex pattern contains unsafe nested quantifiers' };
  }
  try {
    return { regex: new RegExp(source, 'i') };
  } catch {
    return { code: 'INVALID_SEARCH_REGEX', error: 'Invalid regular expression syntax' };
  }
}

function applyDirective(filters: ParsedSearchDirectives, key: string, rawValue: string): void {
  const value = rawValue.trim();
  if (!value) return;
  if (key === 'group' || key === 'pack') {
    filters.group = value;
  } else if (key === 'tag') {
    filters.tags.push(value);
  } else if (key === 'name') {
    filters.name = value;
  } else if (key === 'mcp') {
    filters.mcp = value;
  }
}

export function parseSearchQuery(rawQuery: string, mode: ToolSearchMode = 'auto', explicitGroup?: string): ParsedSearchQuery {
  const filters: ParsedSearchDirectives = { tags: [] };
  let rest = String(rawQuery ?? '');

  if (mode !== 'regex') {
    rest = rest
      .replace(DIRECTIVE_PATTERN, (_match, rawKey: string, rawValue: string) => {
        applyDirective(filters, rawKey.toLowerCase(), rawValue);
        return ' ';
      })
      .trim();
  }

  if (explicitGroup?.trim()) {
    filters.group = explicitGroup.trim();
  }

  const trimmed = rest.trim();
  if (LIST_ALL_QUERIES.has(trimmed)) {
    return { query: undefined, resolvedMode: 'text', isListAll: true, filters };
  }

  const resolvedMode = mode === 'auto' ? (REGEX_META_PATTERN.test(trimmed) ? 'regex' : 'text') : mode;
  return { query: trimmed, resolvedMode, isListAll: false, filters };
}

function resolveLimit(limit?: number): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return DEFAULT_SEARCH_LIMIT;
  const intLimit = Math.trunc(limit);
  if (intLimit < 1) return 1;
  return Math.min(intLimit, MAX_SEARCH_LIMIT);
}

function resolveOffset(offset?: number): number {
  if (typeof offset !== 'number' || !Number.isFinite(offset)) return 0;
  return Math.max(0, Math.trunc(offset));
}

function resolveMaxBytes(maxBytes?: number): number {
  if (typeof maxBytes !== 'number' || !Number.isFinite(maxBytes)) return DEFAULT_SEARCH_MAX_BYTES;
  return Math.max(512, Math.trunc(maxBytes));
}

function resolveSearchFormat(options: ToolSearchOptions): ToolSearchFormat {
  if (options.format === 'summary' || options.format === 'typescript' || options.format === 'json_schema') {
    return options.format;
  }
  return options.includeSchema === true ? 'json_schema' : 'typescript';
}

function normalizeRequestedNames(names?: readonly string[]): string[] {
  if (!Array.isArray(names) || names.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function extractRequiredArguments(schema: ToolParametersSchema | undefined): string[] {
  if (!Array.isArray(schema?.required)) return [];
  return schema.required.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function deriveMcpMetadata(candidate: SearchableToolCandidate): { mcpServer: string; derivedSourceName?: string } {
  const doubleUnderscore = MCP_DOUBLE_UNDERSCORE_PATTERN.exec(candidate.name);
  if (doubleUnderscore) {
    return {
      mcpServer: candidate.mcpServer ?? doubleUnderscore[1],
      derivedSourceName: candidate.sourceName ?? doubleUnderscore[2],
    };
  }
  return { mcpServer: candidate.mcpServer ?? '', derivedSourceName: candidate.sourceName };
}

function dedupeNormalized(values: ReadonlyArray<string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    if (!raw) continue;
    const norm = normalizeSearchText(raw);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    result.push(norm);
  }
  return result;
}

function buildExactNames(
  candidate: SearchableToolCandidate,
  derivedSourceName?: string,
): { rawExactNames: string[]; exactNames: string[]; exactNameWords: string[] } {
  const rawExactNames = [candidate.name, ...(candidate.aliases ?? []), ...(derivedSourceName ? [derivedSourceName] : [])].filter(Boolean);
  const exactNames = dedupeNormalized(rawExactNames);
  const exactNameWords = [...new Set(exactNames.flatMap((entry) => entry.split(' ')).filter(Boolean))];
  return { rawExactNames, exactNames, exactNameWords };
}

function toTagTokens(values: readonly string[]): TagToken[] {
  return values.map((full) => ({ full, words: full.split(' ').filter(Boolean) }));
}

function buildTagIndex(
  candidate: SearchableToolCandidate,
  rawMcpServer: string,
): { tags: string[]; tagEntries: TagToken[]; toolTagEntries: TagToken[]; groupTagEntries: TagToken[] } {
  const curatedToolTags = CURATED_TOOL_TAGS.get(candidate.name) ?? [];
  const curatedGroupTags = CURATED_GROUP_TAGS.get(candidate.group) ?? [];
  const toolTags = dedupeNormalized([...(candidate.tags ?? []), ...curatedToolTags]);
  const groupTags = dedupeNormalized([...curatedGroupTags, candidate.group, rawMcpServer]);
  const tags = dedupeNormalized([...toolTags, ...groupTags]);
  const toolTagEntries = toTagTokens(toolTags);
  const groupTagEntries = toTagTokens(groupTags);
  return { tags, tagEntries: [...toolTagEntries, ...groupTagEntries], toolTagEntries, groupTagEntries };
}

function splitWords(value: string): string[] {
  return value ? value.split(' ') : [];
}

function buildSearchDocument(candidate: SearchableToolCandidate): ToolSearchDocument {
  const { mcpServer: rawMcpServer, derivedSourceName } = deriveMcpMetadata(candidate);
  const { rawExactNames, exactNames, exactNameWords } = buildExactNames(candidate, derivedSourceName);
  const { tags, tagEntries, toolTagEntries, groupTagEntries } = buildTagIndex(candidate, rawMcpServer);
  const name = normalizeSearchText(candidate.name);
  const requiredArguments = extractRequiredArguments(candidate.parametersSchema);
  const context = normalizeSearchText([candidate.description, ...requiredArguments].join(' '));
  const group = normalizeSearchText(candidate.group);
  const mcpServer = normalizeSearchText(rawMcpServer);

  return {
    candidate,
    isMcp: candidate.group === MCP_TOOL_GROUP || Boolean(mcpServer),
    rawName: candidate.name,
    rawDescription: candidate.description ?? '',
    rawExactNames,
    name,
    nameWords: splitWords(name),
    exactNames,
    exactNameWords,
    group,
    groupWords: splitWords(group),
    mcpServer,
    tags,
    tagEntries,
    toolTagEntries,
    groupTagEntries,
    requiredArguments,
    context,
    contextWords: splitWords(context),
  };
}

function matchesGroupFilter(doc: ToolSearchDocument, groupFilter: string): boolean {
  const norm = normalizeSearchText(groupFilter);
  if (!norm) return true;
  if (doc.group === norm || doc.group.startsWith(norm)) return true;
  return doc.groupWords.includes(norm);
}

function matchesMcpFilter(doc: ToolSearchDocument, mcpFilter: string): boolean {
  if (!doc.isMcp) return false;
  const norm = normalizeSearchText(mcpFilter);
  if (!norm) return true;
  if (doc.mcpServer && (doc.mcpServer === norm || doc.mcpServer.startsWith(norm) || doc.mcpServer.includes(norm))) {
    return true;
  }
  return doc.name.startsWith(norm) || doc.name.includes(norm);
}

function matchesTagFilter(doc: ToolSearchDocument, tagFilter: string): boolean {
  const norm = normalizeSearchText(tagFilter);
  if (!norm) return true;
  const st = singular(norm);
  return doc.tagEntries.some(
    (entry) =>
      entry.full === norm || singular(entry.full) === st || entry.words.some((word) => word === norm || singular(word) === st || word.startsWith(norm)),
  );
}

function matchesNameFilter(doc: ToolSearchDocument, nameFilter: string): boolean {
  const lowered = nameFilter.toLowerCase();
  if (doc.rawExactNames.some((raw) => raw.toLowerCase().includes(lowered))) return true;
  const terms = tokenizeSearchQuery(nameFilter);
  if (terms.length === 0) return true;
  return terms.every((term) => doc.name.includes(term) || doc.exactNames.some((entry) => entry.includes(term)));
}

function matchesDirectives(doc: ToolSearchDocument, filters: ParsedSearchDirectives): boolean {
  if (filters.group && !matchesGroupFilter(doc, filters.group)) return false;
  if (filters.mcp && !matchesMcpFilter(doc, filters.mcp)) return false;
  if (filters.name && !matchesNameFilter(doc, filters.name)) return false;
  return filters.tags.every((tag) => matchesTagFilter(doc, tag));
}

function computeNamePhraseBoost(doc: ToolSearchDocument, phrase: string): number {
  const labels = doc.name ? [doc.name, ...doc.exactNames] : doc.exactNames;
  if (labels.some((entry) => entry === phrase)) return 10000;
  const boundaryPrefix = `${phrase} `;
  if (labels.some((entry) => entry.startsWith(boundaryPrefix))) return 8000;
  if (labels.some((entry) => entry.startsWith(phrase))) return 5000;
  if (phrase.includes(' ') && labels.some((entry) => entry.includes(phrase))) return 2000;
  return 0;
}

function scoreTagMatch(
  tagEntries: readonly TagToken[],
  term: string,
  singularTerm: string,
  exactScore: number,
  prefixScore: number,
  substringScore: number,
): number {
  let best = 0;
  for (const tag of tagEntries) {
    if (tag.full === term || singular(tag.full) === singularTerm || tag.words.some((word) => word === term || singular(word) === singularTerm)) {
      return exactScore;
    }
    if (tag.words.some((word) => word.startsWith(term))) {
      best = Math.max(best, prefixScore);
    } else if (tag.full.includes(term)) {
      best = Math.max(best, substringScore);
    }
  }
  return best;
}

function scoreToolTagMatch(tagEntries: readonly TagToken[], term: string, singularTerm: string): number {
  return scoreTagMatch(tagEntries, term, singularTerm, 400, 200, 80);
}

function scoreGroupTagMatch(tagEntries: readonly TagToken[], term: string, singularTerm: string): number {
  return scoreTagMatch(tagEntries, term, singularTerm, 180, 90, 40);
}

function scoreNameMatch(doc: ToolSearchDocument, term: string, singularTerm: string): number {
  if (doc.exactNameWords.some((word) => word === term || singular(word) === singularTerm)) return 800;
  if (doc.exactNameWords.some((word) => word.startsWith(term))) return 450;
  if (doc.name.includes(term) || doc.exactNames.some((entry) => entry.includes(term))) return 150;
  return 0;
}

function scoreSpecificTerm(doc: ToolSearchDocument, term: string): number {
  const singularTerm = singular(term);
  return Math.max(
    scoreNameMatch(doc, term, singularTerm),
    scoreToolTagMatch(doc.toolTagEntries, term, singularTerm),
    scoreGroupTagMatch(doc.groupTagEntries, term, singularTerm),
  );
}

function scoreContextTerm(doc: ToolSearchDocument, term: string): number {
  const singularTerm = singular(term);
  if (doc.contextWords.some((word) => word === term || singular(word) === singularTerm)) return 15;
  if (doc.context.includes(term)) return 5;
  return 0;
}

function scoreDocumentText(doc: ToolSearchDocument, terms: readonly string[], phrase: string, mode: 'specific' | 'broad' | 'relaxed'): number {
  let total = 0;
  let hits = 0;

  for (const term of terms) {
    const specific = scoreSpecificTerm(doc, term);
    const best = mode === 'specific' ? specific : Math.max(specific, scoreContextTerm(doc, term));
    if (best === 0) {
      if (mode !== 'relaxed') return 0;
      continue;
    }
    hits += 1;
    total += best;
  }

  if (hits === 0) return 0;
  return total + computeNamePhraseBoost(doc, phrase);
}

function rankTextPass(docs: readonly ToolSearchDocument[], terms: readonly string[], mode: 'specific' | 'broad' | 'relaxed'): ToolSearchDocument[] {
  const phrase = terms.join(' ');
  const scored: Array<{ doc: ToolSearchDocument; score: number }> = [];
  for (const doc of docs) {
    const score = scoreDocumentText(doc, terms, phrase, mode);
    if (score > 0) scored.push({ doc, score });
  }
  scored.sort((a, b) => b.score - a.score || a.doc.rawName.localeCompare(b.doc.rawName));
  return scored.map((entry) => entry.doc);
}

function scoreRegexSpecific(doc: ToolSearchDocument, regex: RegExp): number {
  const nameTargets = doc.name ? [...doc.rawExactNames, doc.name] : doc.rawExactNames;
  if (nameTargets.some((value) => regex.test(value))) return 10000;
  const metaTargets = [...doc.tags, doc.group, doc.mcpServer].filter(Boolean);
  if (metaTargets.some((value) => regex.test(value))) return 500;
  return 0;
}

function scoreRegexContext(doc: ToolSearchDocument, regex: RegExp): number {
  if (regex.test(doc.rawDescription) || (doc.context && regex.test(doc.context))) return 160;
  return 0;
}

function rankRegexSearch(docs: readonly ToolSearchDocument[], regex: RegExp): ToolSearchDocument[] {
  const specific: Array<{ doc: ToolSearchDocument; score: number }> = [];
  for (const doc of docs) {
    const score = scoreRegexSpecific(doc, regex);
    if (score > 0) specific.push({ doc, score });
  }
  if (specific.length > 0) {
    specific.sort((a, b) => b.score - a.score || a.doc.rawName.localeCompare(b.doc.rawName));
    return specific.map((entry) => entry.doc);
  }

  const broad: Array<{ doc: ToolSearchDocument; score: number }> = [];
  for (const doc of docs) {
    const score = scoreRegexContext(doc, regex);
    if (score > 0) broad.push({ doc, score });
  }
  broad.sort((a, b) => b.score - a.score || a.doc.rawName.localeCompare(b.doc.rawName));
  return broad.map((entry) => entry.doc);
}

const DROPPED_SCHEMA_KEYS = new Set(['$schema', 'title', '$defs', 'definitions']);
const PRIMITIVE_TS_TYPES = new Map<string, string>([
  ['string', 'string'],
  ['number', 'number'],
  ['integer', 'number'],
  ['boolean', 'boolean'],
  ['null', 'null'],
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function getSchemaDefs(schema: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const raw = isPlainRecord(schema.$defs) ? schema.$defs : schema.definitions;
  return isPlainRecord(raw) ? (raw as Record<string, Record<string, unknown>>) : {};
}

function resolveSchemaRef(ref: string, defs: Record<string, Record<string, unknown>>): Record<string, unknown> | null {
  if (ref.startsWith('#/$defs/')) return defs[ref.slice('#/$defs/'.length)] ?? null;
  if (ref.startsWith('#/definitions/')) return defs[ref.slice('#/definitions/'.length)] ?? null;
  return null;
}

function isDefaultIntBound(key: string, value: unknown): boolean {
  return (key === 'minimum' && value === -MAX_SAFE_INT_BOUND) || (key === 'maximum' && value === MAX_SAFE_INT_BOUND);
}

const REDUNDANT_ENTRY_CHECKS: Record<string, (value: unknown, node: Record<string, unknown>) => boolean> = {
  additionalProperties: (value) => value === true,
  required: (value) => Array.isArray(value) && value.length === 0,
  description: (value) => typeof value === 'string' && !value.trim(),
  pattern: (_value, node) => node.format === 'uuid',
};

function isRedundantSchemaEntry(key: string, value: unknown, node: Record<string, unknown>): boolean {
  if (value === undefined || DROPPED_SCHEMA_KEYS.has(key) || isDefaultIntBound(key, value)) return true;
  const check = REDUNDANT_ENTRY_CHECKS[key];
  return check ? check(value, node) : false;
}

function compactDescription(node: Record<string, unknown>): { description?: string } {
  const trimmed = typeof node.description === 'string' ? node.description.trim() : '';
  return trimmed ? { description: trimmed } : {};
}

function compactSchemaRef(
  ref: string,
  node: Record<string, unknown>,
  defs: Record<string, Record<string, unknown>>,
  seenRefs: ReadonlySet<string>,
  depth: number,
): Record<string, unknown> {
  const desc = compactDescription(node);
  if (seenRefs.has(ref) || depth >= 3) return { type: 'object', ...desc };
  const target = resolveSchemaRef(ref, defs);
  if (!target) return { ...desc };
  if (JSON.stringify(target).length > MAX_REF_INLINE_BYTES) return { type: 'object', ...desc };
  const nextSeen = new Set(seenRefs);
  nextSeen.add(ref);
  return { ...compactSchemaNode(target, defs, nextSeen, depth + 1), ...desc };
}

function compactObjectProperties(
  properties: Record<string, unknown>,
  defs: Record<string, Record<string, unknown>>,
  seenRefs: ReadonlySet<string>,
  depth: number,
): Record<string, unknown> {
  const nextProps: Record<string, unknown> = {};
  for (const [propKey, propVal] of Object.entries(properties)) {
    nextProps[propKey] = isPlainRecord(propVal) ? compactSchemaNode(propVal, defs, seenRefs, depth + 1) : propVal;
  }
  return nextProps;
}

function compactUnionBranches(
  branches: readonly unknown[],
  defs: Record<string, Record<string, unknown>>,
  seenRefs: ReadonlySet<string>,
  depth: number,
): unknown[] {
  return branches.map((branch) => (isPlainRecord(branch) ? compactSchemaNode(branch, defs, seenRefs, depth + 1) : branch));
}

const UNION_SCHEMA_KEYS = new Set(['anyOf', 'oneOf']);

function compactPropertiesField(
  value: Record<string, unknown>,
  defs: Record<string, Record<string, unknown>>,
  seenRefs: ReadonlySet<string>,
  depth: number,
): Record<string, unknown> | undefined {
  const nextProps = compactObjectProperties(value, defs, seenRefs, depth);
  return Object.keys(nextProps).length > 0 || depth === 0 ? nextProps : undefined;
}

function compactSchemaFieldValue(
  key: string,
  value: unknown,
  defs: Record<string, Record<string, unknown>>,
  seenRefs: ReadonlySet<string>,
  depth: number,
): unknown {
  if (key === 'properties' && isPlainRecord(value)) return compactPropertiesField(value, defs, seenRefs, depth);
  if (key === 'items' && isPlainRecord(value)) return compactSchemaNode(value, defs, seenRefs, depth + 1);
  if (UNION_SCHEMA_KEYS.has(key) && Array.isArray(value)) return compactUnionBranches(value, defs, seenRefs, depth);
  return value;
}

function compactSchemaNode(
  node: Record<string, unknown>,
  defs: Record<string, Record<string, unknown>>,
  seenRefs: ReadonlySet<string>,
  depth: number,
): Record<string, unknown> {
  if (typeof node.$ref === 'string') return compactSchemaRef(node.$ref, node, defs, seenRefs, depth);
  if (depth >= MAX_COMPACT_SCHEMA_DEPTH) {
    return { type: node.type ?? 'object', ...compactDescription(node) };
  }
  const compacted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (isRedundantSchemaEntry(key, value, node)) continue;
    const nextValue = compactSchemaFieldValue(key, value, defs, seenRefs, depth);
    if (nextValue !== undefined) compacted[key] = nextValue;
  }
  return compacted;
}

function compactSchemaForDiscovery(schema: ToolParametersSchema | undefined): ToolParametersSchema {
  if (!isPlainRecord(schema)) return { type: 'object', properties: {} };
  return compactSchemaNode(schema, getSchemaDefs(schema), new Set(), 0) as ToolParametersSchema;
}

function truncatePropertyDescription(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length > 120 ? `${trimmed.slice(0, 117)}...` : trimmed;
}

function summarizeSingleProperty(prop: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!prop) return {};
  const entry: Record<string, unknown> = {};
  if (prop.type !== undefined) entry.type = prop.type;
  if (Array.isArray(prop.enum) && prop.enum.length <= 12) entry.enum = prop.enum;
  const description = truncatePropertyDescription(prop.description);
  if (description) entry.description = description;
  return entry;
}

function summarizeSchemaShallow(schema: ToolParametersSchema): ToolParametersSchema {
  const rawProps = isPlainRecord(schema.properties) ? (schema.properties as Record<string, Record<string, unknown>>) : {};
  const shallowProps: Record<string, Record<string, unknown>> = {};
  for (const [key, prop] of Object.entries(rawProps)) {
    shallowProps[key] = summarizeSingleProperty(prop);
  }
  const hasRequired = Array.isArray(schema.required) && schema.required.length > 0;
  return { type: 'object', properties: shallowProps, ...(hasRequired ? { required: schema.required } : {}) };
}

function formatTsPropertyKey(key: string): string {
  return VALID_JS_IDENTIFIER_RE.test(key) ? key : JSON.stringify(key);
}

function formatTsUnion(members: readonly string[]): string {
  const unique = [...new Set(members.filter(Boolean))];
  return unique.length > 0 ? unique.join(' | ') : 'unknown';
}

function renderTsUnionBranches(
  branches: readonly Record<string, unknown>[],
  defs: Record<string, Record<string, unknown>>,
  seenRefs: ReadonlySet<string>,
  depth: number,
): string {
  if (branches.length > 8) return 'Record<string, unknown>';
  return formatTsUnion(branches.map((branch) => jsonSchemaToTsType(branch, defs, seenRefs, depth + 1)));
}

function renderTsObjectType(
  node: Record<string, unknown>,
  defs: Record<string, Record<string, unknown>>,
  seenRefs: ReadonlySet<string>,
  depth: number,
): string {
  const props = isPlainRecord(node.properties) ? (node.properties as Record<string, Record<string, unknown>>) : null;
  if (!props || Object.keys(props).length === 0) {
    return node.additionalProperties === false ? '{}' : 'Record<string, unknown>';
  }
  const required = new Set(Array.isArray(node.required) ? node.required.map(String) : []);
  const fields = Object.entries(props).map(([key, propSchema]) => {
    const opt = required.has(key) ? '' : '?';
    const propType = isPlainRecord(propSchema) ? jsonSchemaToTsType(propSchema, defs, seenRefs, depth + 1) : 'unknown';
    return `${formatTsPropertyKey(key)}${opt}: ${propType}`;
  });
  return `{ ${fields.join('; ')} }`;
}

function renderTsRefType(ref: string, defs: Record<string, Record<string, unknown>>, seenRefs: ReadonlySet<string>, depth: number): string {
  if (seenRefs.has(ref)) return 'Record<string, unknown>';
  const target = resolveSchemaRef(ref, defs);
  if (!target || JSON.stringify(target).length > MAX_REF_INLINE_BYTES) return 'Record<string, unknown>';
  const nextSeen = new Set(seenRefs);
  nextSeen.add(ref);
  return jsonSchemaToTsType(target, defs, nextSeen, depth + 1);
}

function renderTsEnumType(values: readonly unknown[]): string {
  const capped = values.slice(0, 16).map((item) => JSON.stringify(item));
  if (values.length > 16) capped.push('string');
  return formatTsUnion(capped);
}

function renderTsArrayType(node: Record<string, unknown>, defs: Record<string, Record<string, unknown>>, seenRefs: ReadonlySet<string>, depth: number): string {
  const itemType = isPlainRecord(node.items) ? jsonSchemaToTsType(node.items, defs, seenRefs, depth + 1) : 'unknown';
  return itemType.includes(' | ') ? `(${itemType})[]` : `${itemType}[]`;
}

function extractSchemaUnion(node: Record<string, unknown>): Record<string, unknown>[] | null {
  if (Array.isArray(node.anyOf)) return node.anyOf as Record<string, unknown>[];
  if (Array.isArray(node.oneOf)) return node.oneOf as Record<string, unknown>[];
  return null;
}

function renderTsSpecialSchemaType(
  node: Record<string, unknown>,
  defs: Record<string, Record<string, unknown>>,
  seenRefs: ReadonlySet<string>,
  depth: number,
): string | null {
  if (typeof node.$ref === 'string') return renderTsRefType(node.$ref, defs, seenRefs, depth);
  if (node.const !== undefined) return JSON.stringify(node.const);
  if (Array.isArray(node.enum) && node.enum.length > 0) return renderTsEnumType(node.enum);
  const union = extractSchemaUnion(node);
  return union ? renderTsUnionBranches(union, defs, seenRefs, depth) : null;
}

function renderTsByDeclaredType(
  node: Record<string, unknown>,
  defs: Record<string, Record<string, unknown>>,
  seenRefs: ReadonlySet<string>,
  depth: number,
): string {
  if (Array.isArray(node.type)) {
    return formatTsUnion(node.type.map((entry) => jsonSchemaToTsType({ ...node, type: entry }, defs, seenRefs, depth)));
  }
  if (typeof node.type === 'string') {
    const primitive = PRIMITIVE_TS_TYPES.get(node.type);
    if (primitive) return primitive;
    if (node.type === 'array') return renderTsArrayType(node, defs, seenRefs, depth);
  }
  if (node.type === 'object' || isPlainRecord(node.properties)) return renderTsObjectType(node, defs, seenRefs, depth);
  return 'unknown';
}

function jsonSchemaToTsType(
  node: Record<string, unknown>,
  defs: Record<string, Record<string, unknown>>,
  seenRefs: ReadonlySet<string>,
  depth: number,
): string {
  if (depth > MAX_TS_TYPE_DEPTH) return 'unknown';
  return renderTsSpecialSchemaType(node, defs, seenRefs, depth) ?? renderTsByDeclaredType(node, defs, seenRefs, depth);
}

function conciseJsDocSummary(description: string): string {
  const collapsed = description.replace(/\*\//g, '* /').replace(/\s+/g, ' ').trim();
  if (collapsed.length <= 160) return collapsed;
  const sentenceEnd = collapsed.indexOf('. ');
  if (sentenceEnd > 0 && sentenceEnd <= 160) return collapsed.slice(0, sentenceEnd + 1);
  return `${collapsed.slice(0, 157)}...`;
}

export function renderCompactTypeScriptSignature(name: string, parametersSchema: ToolParametersSchema | undefined): string {
  const schema = (parametersSchema ?? { type: 'object', properties: {} }) as Record<string, unknown>;
  const defs = getSchemaDefs(schema);
  const props = isPlainRecord(schema.properties) ? (schema.properties as Record<string, unknown>) : {};
  const hasProps = Object.keys(props).length > 0;
  const argSignature = hasProps
    ? `args: ${renderTsObjectType(schema, defs, new Set(), 0)}`
    : schema.additionalProperties === false
      ? ''
      : 'args?: Record<string, unknown>';
  return `${name}(${argSignature}): Promise<unknown>`;
}

function renderTypeScriptSignature(doc: ToolSearchDocument): string {
  const signature = renderCompactTypeScriptSignature(doc.rawName, doc.candidate.parametersSchema);
  const summary = conciseJsDocSummary(doc.rawDescription);
  const jsDoc = summary ? `/** ${summary} */\n` : '';
  return `${jsDoc}${signature}`;
}

function toSearchResult(doc: ToolSearchDocument, format: ToolSearchFormat): ToolSearchResult {
  const { candidate, requiredArguments } = doc;
  return {
    name: candidate.name,
    description: candidate.description,
    ...(candidate.group ? { group: candidate.group } : {}),
    ...(requiredArguments.length > 0 ? { requiredArguments } : {}),
    ...(format === 'json_schema' ? { parameters: compactSchemaForDiscovery(candidate.parametersSchema) } : {}),
    ...(format === 'typescript' ? { signature: renderTypeScriptSignature(doc) } : {}),
  };
}

function groupSortPriority(group: string): number {
  return group === MCP_TOOL_GROUP ? 200 : (GROUP_PRIORITY.get(group) ?? 150);
}

function catalogBucketPriority(doc: ToolSearchDocument): number {
  if (doc.isMcp) return 200;
  if (LEGACY_HOOK_TOOL_NAMES.has(doc.rawName)) return 170;
  return groupSortPriority(doc.candidate.group);
}

function catalogToolTier(doc: ToolSearchDocument): number {
  if (LEGACY_HOOK_TOOL_NAMES.has(doc.rawName)) return 3;
  if (CORE_CATALOG_TOOL_NAMES.has(doc.rawName)) return 0;
  if (SECONDARY_CATALOG_TOOL_NAMES.has(doc.rawName)) return 2;
  return 1;
}

function compareCatalogDocs(a: ToolSearchDocument, b: ToolSearchDocument): number {
  return (
    Number(a.isMcp) - Number(b.isMcp) ||
    catalogToolTier(a) - catalogToolTier(b) ||
    catalogBucketPriority(a) - catalogBucketPriority(b) ||
    a.rawName.localeCompare(b.rawName)
  );
}

function summarizeGroups(docs: readonly ToolSearchDocument[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const doc of docs) {
    const group = doc.candidate.group || 'other';
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  const ordered = [...counts.entries()].sort(([left], [right]) => {
    return groupSortPriority(left) - groupSortPriority(right) || left.localeCompare(right);
  });
  return Object.fromEntries(ordered);
}

function jsonByteLength(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

function indexDocsByName(docs: readonly ToolSearchDocument[]) {
  const byExact = new Map<string, ToolSearchDocument>();
  const byLower = new Map<string, ToolSearchDocument>();
  const byAlias = new Map<string, ToolSearchDocument>();
  for (const doc of docs) {
    if (!byExact.has(doc.rawName)) byExact.set(doc.rawName, doc);
    const lower = doc.rawName.toLowerCase();
    if (!byLower.has(lower)) byLower.set(lower, doc);
    for (const rawAlias of doc.rawExactNames) {
      const aliasLower = rawAlias.toLowerCase();
      if (!byAlias.has(aliasLower)) byAlias.set(aliasLower, doc);
    }
  }
  return { byExact, byLower, byAlias };
}

function selectExactNames(docs: readonly ToolSearchDocument[], requestedNames: readonly string[]): ToolSearchDocument[] {
  const { byExact, byLower, byAlias } = indexDocsByName(docs);
  const seen = new Set<string>();
  const matched: ToolSearchDocument[] = [];
  for (const requested of requestedNames) {
    const lower = requested.toLowerCase();
    const doc = byExact.get(requested) ?? byLower.get(lower) ?? byAlias.get(lower);
    if (!doc || seen.has(doc.rawName)) continue;
    seen.add(doc.rawName);
    matched.push(doc);
  }
  return matched;
}

type FinalizeParams = {
  matchMode: ToolSearchMatchMode;
  limit: number;
  offset: number;
  format: ToolSearchFormat;
  maxBytes: number;
  groups?: Record<string, number>;
  groupLabel?: string;
};

function fitFirstItem(item: ToolSearchResult, usedBytes: number, maxBytes: number): { item: ToolSearchResult; bytes: number } {
  const rawBytes = jsonByteLength(item);
  if (usedBytes + rawBytes <= maxBytes || !item.parameters) return { item, bytes: rawBytes };
  const compacted = { ...item, parameters: summarizeSchemaShallow(item.parameters) };
  return { item: compacted, bytes: jsonByteLength(compacted) };
}

function collectBudgetedPage(docs: readonly ToolSearchDocument[], params: FinalizeParams, shellOverhead: number): ToolSearchResult[] {
  const endBound = Math.min(docs.length, params.offset + params.limit);
  const tools: ToolSearchResult[] = [];
  let usedBytes = shellOverhead;
  for (let index = params.offset; index < endBound; index += 1) {
    const candidate = toSearchResult(docs[index], params.format);
    if (tools.length === 0) {
      const first = fitFirstItem(candidate, usedBytes, params.maxBytes);
      tools.push(first.item);
      usedBytes += first.bytes;
      continue;
    }
    const itemBytes = jsonByteLength(candidate) + 1;
    if (usedBytes + itemBytes > params.maxBytes) break;
    tools.push(candidate);
    usedBytes += itemBytes;
  }
  return tools;
}

function finalizeOutcome(docs: readonly ToolSearchDocument[], params: FinalizeParams): ToolSearchOutcome {
  const { matchMode, offset, groups, groupLabel } = params;
  const total = docs.length;
  const groupsPart = groups ? { groups } : {};
  if (offset >= total) {
    return { tools: [], total, offset, hasMore: false, ...groupsPart, matchMode };
  }
  const groupOverhead = groupLabel ? { group: groupLabel } : {};
  const shellOverhead = jsonByteLength({ ...groupOverhead, tools: [], total, offset, hasMore: true, nextOffset: total, ...groupsPart, matchMode });
  const tools = collectBudgetedPage(docs, params, shellOverhead);
  const nextIndex = offset + tools.length;
  const hasMore = nextIndex < total;
  return {
    tools,
    total,
    offset,
    hasMore,
    ...(hasMore ? { nextOffset: nextIndex } : {}),
    ...groupsPart,
    matchMode,
  };
}

function runTextSearch(docs: readonly ToolSearchDocument[], query: string, params: Omit<FinalizeParams, 'matchMode'>): ToolSearchOutcome {
  const terms = tokenizeSearchQuery(query);
  if (terms.length === 0) {
    return finalizeOutcome([], { ...params, matchMode: 'specific' });
  }

  const specificMatches = rankTextPass(docs, terms, 'specific');
  if (specificMatches.length > 0) {
    return finalizeOutcome(specificMatches, { ...params, matchMode: 'specific' });
  }

  const broadMatches = rankTextPass(docs, terms, 'broad');
  if (broadMatches.length > 0) {
    return finalizeOutcome(broadMatches, { ...params, matchMode: 'broad' });
  }

  if (terms.length > 1) {
    const relaxedMatches = rankTextPass(docs, terms, 'relaxed');
    if (relaxedMatches.length > 0) {
      return finalizeOutcome(relaxedMatches, { ...params, matchMode: 'relaxed' });
    }
  }

  return finalizeOutcome([], { ...params, matchMode: 'specific' });
}

export function searchToolCatalog(candidates: readonly SearchableToolCandidate[], rawQuery: string, options: ToolSearchOptions = {}): ToolSearchOutcome {
  const mode = options.mode ?? 'auto';
  const limit = resolveLimit(options.limit);
  const offset = resolveOffset(options.offset);
  const maxBytes = resolveMaxBytes(options.maxBytes);
  const format = resolveSearchFormat(options);
  const parsed = parseSearchQuery(rawQuery, mode, options.group);
  const docs = candidates.map(buildSearchDocument).filter((doc) => matchesDirectives(doc, parsed.filters));
  const baseParams = { limit, offset, format, maxBytes };

  const requestedNames = normalizeRequestedNames(options.names);
  if (requestedNames.length > 0) {
    return finalizeOutcome(selectExactNames(docs, requestedNames), { ...baseParams, matchMode: 'names' });
  }

  if (parsed.isListAll || !parsed.query) {
    const sorted = [...docs].sort(compareCatalogDocs);
    return finalizeOutcome(sorted, { ...baseParams, matchMode: 'catalog', groups: summarizeGroups(sorted) });
  }

  if (parsed.resolvedMode === 'regex') {
    const validated = validateSearchRegex(parsed.query);
    if (!validated.regex) {
      if (mode === 'auto' && validated.code === 'INVALID_SEARCH_REGEX') {
        return runTextSearch(docs, parsed.query, baseParams);
      }
      return { tools: [], total: 0, offset, matchMode: 'invalid_regex', hasMore: false, error: validated.error };
    }
    return finalizeOutcome(rankRegexSearch(docs, validated.regex), { ...baseParams, matchMode: 'regex' });
  }

  return runTextSearch(docs, parsed.query, baseParams);
}

type GroupBucket = {
  group: string;
  description: string;
  groupNorm: string;
  groupWords: string[];
  descNorm: string;
  descWords: string[];
  tagEntries: TagToken[];
  docs: ToolSearchDocument[];
};

function describeGroup(group: string): string {
  return GROUP_DESCRIPTIONS.get(group) ?? `Tools in the "${group}" group.`;
}

function buildGroupBuckets(docs: readonly ToolSearchDocument[]): GroupBucket[] {
  const grouped = new Map<string, ToolSearchDocument[]>();
  for (const doc of docs) {
    const group = doc.candidate.group || 'other';
    const list = grouped.get(group);
    if (list) list.push(doc);
    else grouped.set(group, [doc]);
  }
  return [...grouped.entries()]
    .sort(([left], [right]) => groupSortPriority(left) - groupSortPriority(right) || left.localeCompare(right))
    .map(([group, groupDocs]) => {
      const sortedDocs = [...groupDocs].sort(compareCatalogDocs);
      const description = describeGroup(group);
      const groupNorm = normalizeSearchText(group);
      const descNorm = normalizeSearchText(description);
      const curatedGroupTags = CURATED_GROUP_TAGS.get(group) ?? [];
      return {
        group,
        description,
        groupNorm,
        groupWords: splitWords(groupNorm),
        descNorm,
        descWords: splitWords(descNorm),
        tagEntries: toTagTokens(dedupeNormalized([...curatedGroupTags, group])),
        docs: sortedDocs,
      };
    });
}

function scoreGroupSlugMatch(bucket: GroupBucket, term: string, singularTerm: string): number {
  if (bucket.groupNorm === term || singular(bucket.groupNorm) === singularTerm) return 1000;
  if (bucket.groupWords.some((word) => word === term || singular(word) === singularTerm)) return 900;
  if (bucket.groupWords.some((word) => word.startsWith(term))) return 600;
  if (bucket.groupNorm.includes(term)) return 250;
  return 0;
}

function scoreGroupDescriptionMatch(bucket: GroupBucket, term: string, singularTerm: string): number {
  if (bucket.descWords.some((word) => word === term || singular(word) === singularTerm)) return 300;
  if (bucket.descNorm.includes(term)) return 120;
  return 0;
}

function scoreGroupMemberTerm(docs: readonly ToolSearchDocument[], term: string): number {
  let best = 0;
  let matches = 0;
  for (const doc of docs) {
    const specific = Math.min(scoreSpecificTerm(doc, term), 400);
    const context = specific > 0 ? 0 : Math.min(scoreContextTerm(doc, term) * 5, 80);
    const score = Math.max(specific, context);
    if (score > 0) {
      matches += 1;
      if (score > best) best = score;
    }
  }
  return best > 0 ? best + Math.min(matches * 4, 40) : 0;
}

function scoreGroupForTerm(bucket: GroupBucket, term: string): number {
  const singularTerm = singular(term);
  return Math.max(
    scoreGroupSlugMatch(bucket, term, singularTerm),
    scoreTagMatch(bucket.tagEntries, term, singularTerm, 500, 250, 100),
    scoreGroupDescriptionMatch(bucket, term, singularTerm),
    scoreGroupMemberTerm(bucket.docs, term),
  );
}

function scoreGroupForTerms(bucket: GroupBucket, terms: readonly string[], requireAll: boolean): number {
  let total = 0;
  let hits = 0;
  for (const term of terms) {
    const score = scoreGroupForTerm(bucket, term);
    if (score === 0) {
      if (requireAll) return 0;
      continue;
    }
    hits += 1;
    total += score;
  }
  if (hits === 0) return 0;
  return requireAll ? total : hits * 1000 + total;
}

function rankGroupBuckets(buckets: readonly GroupBucket[], terms: readonly string[], requireAll: boolean): GroupBucket[] {
  const scored: Array<{ bucket: GroupBucket; score: number }> = [];
  for (const bucket of buckets) {
    const score = scoreGroupForTerms(bucket, terms, requireAll);
    if (score > 0) scored.push({ bucket, score });
  }
  scored.sort(
    (a, b) => b.score - a.score || groupSortPriority(a.bucket.group) - groupSortPriority(b.bucket.group) || a.bucket.group.localeCompare(b.bucket.group),
  );
  return scored.map((entry) => entry.bucket);
}

function filterGroupBuckets(buckets: readonly GroupBucket[], rawQuery?: string): GroupBucket[] {
  const trimmed = String(rawQuery ?? '').trim();
  if (LIST_ALL_QUERIES.has(trimmed)) return [...buckets];
  const terms = tokenizeSearchQuery(trimmed);
  if (terms.length === 0) return [...buckets];
  const strict = rankGroupBuckets(buckets, terms, true);
  if (strict.length > 0 || terms.length <= 1) return strict;
  return rankGroupBuckets(buckets, terms, false);
}

function toGroupSummary(bucket: GroupBucket): ToolGroupSummary {
  return {
    group: bucket.group,
    description: bucket.description,
    toolCount: bucket.docs.length,
    tools: bucket.docs.map((doc) => doc.rawName),
  };
}

function fitFirstGroupSummary(item: ToolGroupSummary, usedBytes: number, maxBytes: number): { item: ToolGroupSummary; bytes: number } {
  const rawBytes = jsonByteLength(item);
  if (usedBytes + rawBytes <= maxBytes || item.tools.length === 0) return { item, bytes: rawBytes };
  const trimmedTools = [...item.tools];
  while (trimmedTools.length > 0 && usedBytes + jsonByteLength({ ...item, tools: trimmedTools }) > maxBytes) {
    trimmedTools.pop();
  }
  const fitted = { ...item, tools: trimmedTools };
  return { item: fitted, bytes: jsonByteLength(fitted) };
}

function paginateGroupBuckets(buckets: readonly GroupBucket[], limit: number, offset: number, maxBytes: number): ToolListGroupsOutcome {
  const totalGroups = buckets.length;
  const totalTools = buckets.reduce((sum, bucket) => sum + bucket.docs.length, 0);
  if (offset >= totalGroups) {
    return { groups: [], totalGroups, totalTools, offset, hasMore: false, matchMode: 'groups' };
  }
  const shellOverhead = jsonByteLength({ groups: [], totalGroups, totalTools, offset, hasMore: true, nextOffset: totalGroups, matchMode: 'groups' });
  const endBound = Math.min(totalGroups, offset + limit);
  const groups: ToolGroupSummary[] = [];
  let usedBytes = shellOverhead;
  for (let index = offset; index < endBound; index += 1) {
    const summary = toGroupSummary(buckets[index]);
    if (groups.length === 0) {
      const first = fitFirstGroupSummary(summary, usedBytes, maxBytes);
      groups.push(first.item);
      usedBytes += first.bytes;
      continue;
    }
    const itemBytes = jsonByteLength(summary) + 1;
    if (usedBytes + itemBytes > maxBytes) break;
    groups.push(summary);
    usedBytes += itemBytes;
  }
  const nextIndex = offset + groups.length;
  const hasMore = nextIndex < totalGroups;
  return {
    groups,
    totalGroups,
    totalTools,
    offset,
    hasMore,
    ...(hasMore ? { nextOffset: nextIndex } : {}),
    matchMode: 'groups',
  };
}

function selectGroupDocs(docs: readonly ToolSearchDocument[], requestedGroup: string): { canonicalGroup: string; matched: ToolSearchDocument[] } {
  const lowered = requestedGroup.toLowerCase();
  const norm = normalizeSearchText(requestedGroup);
  const exact = docs.filter((doc) => doc.candidate.group.toLowerCase() === lowered || (norm !== '' && doc.group === norm));
  const matched = exact.length > 0 ? exact : docs.filter((doc) => matchesGroupFilter(doc, requestedGroup));
  const distinctGroups = new Set(matched.map((doc) => doc.candidate.group));
  const canonicalGroup = distinctGroups.size === 1 ? matched[0].candidate.group : requestedGroup;
  return { canonicalGroup, matched };
}

function buildMissingGroupOutcome(docs: readonly ToolSearchDocument[], requestedGroup: string, offset: number): ToolListGroupToolsOutcome {
  const available = buildGroupBuckets(docs).map((bucket) => bucket.group);
  const hint = available.length > 0 ? ` Available groups: ${available.join(', ')}.` : '';
  return {
    group: requestedGroup,
    tools: [],
    total: 0,
    offset,
    hasMore: false,
    matchMode: 'catalog',
    error: `Tool group "${requestedGroup}" has no permitted tools.${hint}`,
  };
}

function searchMatchedGroupDocs(matched: readonly ToolSearchDocument[], rawQuery: string, baseParams: Omit<FinalizeParams, 'matchMode'>): ToolSearchOutcome {
  const parsed = parseSearchQuery(rawQuery, 'auto');
  if (parsed.isListAll || !parsed.query) {
    return finalizeOutcome([...matched].sort(compareCatalogDocs), { ...baseParams, matchMode: 'catalog' });
  }
  if (parsed.resolvedMode !== 'regex') {
    return runTextSearch(matched, parsed.query, baseParams);
  }
  const validated = validateSearchRegex(parsed.query);
  if (validated.regex) {
    return finalizeOutcome(rankRegexSearch(matched, validated.regex), { ...baseParams, matchMode: 'regex' });
  }
  if (validated.code === 'INVALID_SEARCH_REGEX') {
    return runTextSearch(matched, parsed.query, baseParams);
  }
  return { tools: [], total: 0, offset: baseParams.offset, hasMore: false, matchMode: 'invalid_regex', error: validated.error };
}

function listToolsInGroup(docs: readonly ToolSearchDocument[], requestedGroup: string, options: ToolListOptions): ToolListGroupToolsOutcome {
  const offset = resolveOffset(options.offset);
  const { canonicalGroup, matched } = selectGroupDocs(docs, requestedGroup);
  if (matched.length === 0) return buildMissingGroupOutcome(docs, requestedGroup, offset);

  const baseParams = {
    limit: resolveLimit(options.limit),
    offset,
    format: resolveSearchFormat(options),
    maxBytes: resolveMaxBytes(options.maxBytes),
    groupLabel: canonicalGroup,
  };
  const outcome = searchMatchedGroupDocs(matched, String(options.query ?? '').trim(), baseParams);
  return {
    group: canonicalGroup,
    tools: outcome.tools,
    total: outcome.total,
    offset: outcome.offset,
    hasMore: outcome.hasMore,
    ...(outcome.nextOffset !== undefined ? { nextOffset: outcome.nextOffset } : {}),
    matchMode: outcome.matchMode,
    ...(outcome.error ? { error: outcome.error } : {}),
  };
}

export function listToolsCatalog(candidates: readonly SearchableToolCandidate[], options: ToolListOptions = {}): ToolListOutcome {
  const docs = candidates.map(buildSearchDocument);
  const requestedGroup = options.group?.trim();
  if (requestedGroup) {
    return listToolsInGroup(docs, requestedGroup, options);
  }
  const limit = resolveLimit(options.limit);
  const offset = resolveOffset(options.offset);
  const maxBytes = resolveMaxBytes(options.maxBytes);
  const buckets = filterGroupBuckets(buildGroupBuckets(docs), options.query);
  return paginateGroupBuckets(buckets, limit, offset, maxBytes);
}

function buildBigrams(value: string): Set<string> {
  const clean = value.replace(/\s+/g, '');
  const bigrams = new Set<string>();
  for (let i = 0; i < clean.length - 1; i += 1) {
    bigrams.add(clean.slice(i, i + 2));
  }
  return bigrams;
}

function diceSimilarity(left: string, right: string): number {
  const leftBigrams = buildBigrams(left);
  const rightBigrams = buildBigrams(right);
  if (leftBigrams.size === 0 || rightBigrams.size === 0) return 0;
  let overlap = 0;
  for (const gram of leftBigrams) {
    if (rightBigrams.has(gram)) overlap += 1;
  }
  return (2 * overlap) / (leftBigrams.size + rightBigrams.size);
}

export function suggestSimilarTools(candidates: readonly SearchableToolCandidate[], unknownName: string, limit = 5): string[] {
  const target = normalizeSearchText(unknownName);
  if (!target || candidates.length === 0) return [];

  const fromSearch = searchToolCatalog(candidates, unknownName, { mode: 'text', limit, format: 'summary' }).tools.map((tool) => tool.name);
  const suggestions = [...fromSearch];
  if (suggestions.length >= limit) return suggestions.slice(0, limit);

  const seen = new Set(suggestions);
  const fuzzy = candidates
    .filter((candidate) => !seen.has(candidate.name))
    .map((candidate) => ({ name: candidate.name, score: diceSimilarity(target, normalizeSearchText(candidate.name)) }))
    .filter((entry) => entry.score >= 0.35)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  for (const entry of fuzzy) {
    if (suggestions.length >= limit) break;
    suggestions.push(entry.name);
  }

  return suggestions;
}
