import { readdir, realpath, stat } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import type { DataSource } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';

/** Origin marker stored on derived sources, distinguishing Project Index sources from user documents. */
export type ProjectHistoryOrigin = 'dotagents' | 'conversation' | 'task' | 'memory' | 'chronicle';

export const ALL_PROJECT_HISTORY_ORIGINS: readonly ProjectHistoryOrigin[] = ['dotagents', 'conversation', 'task', 'memory', 'chronicle'];

export interface DerivedProjectIndexItem {
  origin: ProjectHistoryOrigin;
  refId: string;
  name: string;
  content: string;
}

const MAX_DOTAGENTS_FILES = 500;
const MAX_DOTAGENTS_FILE_BYTES = 512 * 1024;
const EXCLUDED_DIRS = new Set(['.git', 'node_modules', 'dist', 'knowledges', 'knowledge', '.cache', 'tmp']);
const EXCLUDED_FILENAMES = new Set(['.ds_store', 'package-lock.json', 'bun.lock', 'bun.lockb', 'yarn.lock', 'pnpm-lock.yaml']);
const EXCLUDED_EXTENSIONS = new Set(['.env', '.key', '.pem', '.p12', '.pfx', '.crt', '.jks', '.lock']);
const ALLOWED_EXTENSIONS = new Set(['.md', '.markdown', '.txt', '.yaml', '.yml', '.json', '.ts', '.js', '.mjs', '.toml', '.mdc']);

function isExcludedFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  if (lower === '.env' || lower.startsWith('.env.') || lower.endsWith('.env')) return true;
  if (EXCLUDED_FILENAMES.has(lower)) return true;
  const ext = extname(lower);
  return EXCLUDED_EXTENSIONS.has(ext) || !ALLOWED_EXTENSIONS.has(ext);
}

function parseJsonSafe(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return null;
  }
}

export function extractMessageText(content: unknown): string {
  const value = typeof content === 'string' ? (parseJsonSafe(content) ?? content) : content;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((part) =>
        part && typeof part === 'object' && 'text' in part ? String((part as { text: unknown }).text ?? '') : typeof part === 'string' ? part : '',
      )
      .filter((text) => text.trim().length > 0)
      .join('\n');
  }
  return value && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '');
}

async function tableExists(dataSource: DataSource, tableName: string): Promise<boolean> {
  try {
    const rows = (await dataSource.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ? LIMIT 1", [tableName])) as unknown[];
    return rows.length > 0;
  } catch {
    return false;
  }
}

async function readContainedTextFile(fullPath: string, realRoot: string): Promise<string | null> {
  try {
    const resolved = await realpath(fullPath);
    if (resolved !== realRoot && !resolved.startsWith(`${realRoot}${sep}`)) return null;
    const fileInfo = await stat(resolved);
    if (!fileInfo.isFile() || fileInfo.size === 0 || fileInfo.size > MAX_DOTAGENTS_FILE_BYTES) return null;
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await Bun.file(resolved).arrayBuffer());
    return text.trim() ? text : null;
  } catch {
    return null;
  }
}

function buildDotAgentsRefId(realRoot: string, fullPath: string, refPrefix: string): string {
  const rel = relative(realRoot, fullPath).replaceAll('\\', '/');
  return refPrefix ? `${refPrefix}/${rel}` : rel;
}

async function appendDotAgentsFileEntry(
  fullPath: string,
  realRoot: string,
  refId: string,
  out: DerivedProjectIndexItem[],
  budget: { remaining: number },
): Promise<void> {
  const text = await readContainedTextFile(fullPath, realRoot);
  if (!text) return;
  budget.remaining--;
  out.push({ origin: 'dotagents', refId, name: `.agents: ${refId}`, content: `# ${refId}\n\n${text}` });
}

async function processDotAgentsEntry(
  entry: { name: string; isDirectory: () => boolean; isFile: () => boolean; isSymbolicLink: () => boolean },
  dir: string,
  realRoot: string,
  refPrefix: string,
  onlyRefId: string | undefined,
  out: DerivedProjectIndexItem[],
  budget: { remaining: number },
): Promise<void> {
  const fullPath = join(dir, entry.name);
  if (entry.isDirectory()) {
    if (!EXCLUDED_DIRS.has(entry.name.toLowerCase())) await walkDotAgentsDir(fullPath, realRoot, refPrefix, onlyRefId, out, budget);
    return;
  }
  if (!(entry.isFile() || entry.isSymbolicLink()) || isExcludedFile(entry.name)) return;
  const refId = buildDotAgentsRefId(realRoot, fullPath, refPrefix);
  if (onlyRefId && refId !== onlyRefId) return;
  await appendDotAgentsFileEntry(fullPath, realRoot, refId, out, budget);
}

async function walkDotAgentsDir(
  dir: string,
  realRoot: string,
  refPrefix: string,
  onlyRefId: string | undefined,
  out: DerivedProjectIndexItem[],
  budget: { remaining: number },
): Promise<void> {
  if (budget.remaining <= 0) return;
  const entries = (await readdir(dir, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (budget.remaining <= 0) return;
    await processDotAgentsEntry(entry, dir, realRoot, refPrefix, onlyRefId, out, budget);
  }
}

async function collectFilesUnderRoot(params: {
  rootDir: string;
  refPrefix: string;
  onlyRefId?: string;
  out: DerivedProjectIndexItem[];
  budget: { remaining: number };
}): Promise<void> {
  if (params.budget.remaining <= 0) return;
  const realRoot = await realpath(params.rootDir).catch(() => null);
  if (!realRoot) return;
  await walkDotAgentsDir(realRoot, realRoot, params.refPrefix, params.onlyRefId, params.out, params.budget);
}

async function appendSingleRootFile(
  filePath: string,
  refId: string,
  onlyRefId: string | undefined,
  out: DerivedProjectIndexItem[],
  budget: { remaining: number },
): Promise<void> {
  if (budget.remaining <= 0 || (onlyRefId && refId !== onlyRefId)) return;
  const realParent = await realpath(resolve(filePath, '..')).catch(() => null);
  if (!realParent) return;
  const text = await readContainedTextFile(filePath, realParent);
  if (!text) return;
  budget.remaining--;
  out.push({ origin: 'dotagents', refId, name: `.agents: ${refId}`, content: `# ${refId}\n\n${text}` });
}

function extractSubprojectPaths(raw: unknown): string[] {
  const parsed = parseJsonSafe(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((entry) => (entry && typeof entry === 'object' && typeof (entry as { path?: unknown }).path === 'string' ? (entry as { path: string }).path : ''))
    .map((p) =>
      p
        .trim()
        .replaceAll('\\', '/')
        .replace(/^\.\//, '')
        .replace(/^\/+|\/+$/g, ''),
    )
    .filter((p) => Boolean(p) && !p.includes('..'));
}

export async function collectDotAgentsItems(dataSource: DataSource, projectId: UUID, onlyRefId?: string): Promise<DerivedProjectIndexItem[]> {
  const rows = (await dataSource
    .query('SELECT localFolderPath, harnessRepositoryPath, subprojects FROM project_entity WHERE id = ? LIMIT 1', [projectId])
    .catch(() => [])) as Array<{ localFolderPath?: string | null; harnessRepositoryPath?: string | null; subprojects?: unknown }>;
  const project = rows[0];
  if (!project) return [];

  const localFolder = project.localFolderPath?.trim() || null;
  const dedicatedHarness = project.harnessRepositoryPath?.trim() || null;
  const harnessRoot = dedicatedHarness ? resolve(dedicatedHarness) : localFolder ? join(resolve(localFolder), '.agents') : null;
  const out: DerivedProjectIndexItem[] = [];
  const budget = { remaining: MAX_DOTAGENTS_FILES };

  if (harnessRoot) await collectFilesUnderRoot({ rootDir: harnessRoot, refPrefix: '', onlyRefId, out, budget });
  if (!localFolder) return out;

  await appendSingleRootFile(join(resolve(localFolder), 'AGENTS.md'), 'AGENTS.md', onlyRefId, out, budget);
  for (const relPath of extractSubprojectPaths(project.subprojects)) {
    await collectFilesUnderRoot({ rootDir: join(resolve(localFolder), relPath, '.agents'), refPrefix: `subprojects/${relPath}`, onlyRefId, out, budget });
  }
  return out;
}

export async function collectConversationItems(dataSource: DataSource, projectId: UUID, onlyRefId?: string): Promise<DerivedProjectIndexItem[]> {
  if (!(await tableExists(dataSource, 'conversation_entity')) || !(await tableExists(dataSource, 'message_entity'))) return [];
  const conversations = (await dataSource.query(
    `SELECT id, title FROM conversation_entity WHERE projectId = ?${onlyRefId ? ' AND id = ?' : ''}`,
    onlyRefId ? [projectId, onlyRefId] : [projectId],
  )) as Array<{ id: string; title: string | null }>;

  const items: DerivedProjectIndexItem[] = [];
  for (const conversation of conversations) {
    const messages = (await dataSource.query(
      'SELECT role, content, createdAt FROM message_entity WHERE conversationId = ? AND (contextExcluded IS NULL OR contextExcluded = 0) ORDER BY createdAt ASC',
      [conversation.id],
    )) as Array<{ role: string; content: unknown; createdAt: string }>;
    if (messages.length === 0) continue;
    const transcript = messages
      .map((message) => `### ${message.role}\n${extractMessageText(message.content)}`)
      .filter((block) => block.trim().length > 0)
      .join('\n\n');
    if (!transcript.trim()) continue;
    const title = conversation.title?.trim() || 'Conversation';
    items.push({ origin: 'conversation', refId: conversation.id, name: `Conversation: ${title}`, content: `# ${title}\n\n${transcript}` });
  }
  return items;
}

type TaskRow = {
  id: string;
  title?: string | null;
  type?: string | null;
  status?: string | null;
  input?: string | null;
  output?: string | null;
  agentFinalReport?: string | null;
  terminalOutcome?: unknown;
  stepExecutions?: unknown;
};

type TaskCommentRow = { authorName?: string | null; authorType?: string | null; body: string };

function formatOutcomeSection(rawOutcome: unknown): string {
  const outcome = parseJsonSafe(rawOutcome) as { summary?: string | null; walkthrough?: string | null; validation?: string | null } | null;
  if (!outcome) return '';
  const lines = [
    outcome.summary ? `Summary: ${outcome.summary}` : '',
    outcome.walkthrough ? `Walkthrough: ${outcome.walkthrough}` : '',
    outcome.validation ? `Validation: ${outcome.validation}` : '',
  ].filter(Boolean);
  return lines.length > 0 ? `## Terminal Outcome\n${lines.join('\n\n')}` : '';
}

function formatStepsSection(rawSteps: unknown): string {
  const steps = parseJsonSafe(rawSteps);
  if (!Array.isArray(steps) || steps.length === 0) return '';
  const lines = steps
    .filter((step): step is { stepName?: string; name?: string; status?: string; output?: string } => Boolean(step && typeof step === 'object'))
    .map((step) => {
      const label = step.stepName ?? step.name ?? 'step';
      const snippet = typeof step.output === 'string' && step.output.trim() ? `: ${step.output.trim().slice(0, 500)}` : '';
      return `- ${label} (${step.status ?? 'unknown'})${snippet}`;
    });
  return lines.length > 0 ? `## Steps\n${lines.join('\n')}` : '';
}

function formatTaskContent(task: TaskRow, comments: readonly TaskCommentRow[]): string {
  const title = task.title?.trim() || `Task ${task.id.slice(0, 8)}`;
  const commentLines = comments.filter((c) => c.body?.trim()).map((c) => `### ${c.authorName?.trim() || c.authorType || 'note'}\n${c.body.trim()}`);
  return [
    `# ${title}`,
    `Status: ${task.status ?? 'unknown'} · Type: ${task.type ?? 'raw'}`,
    task.input?.trim() ? `## Input\n${task.input.trim()}` : '',
    task.output?.trim() ? `## Output\n${task.output.trim()}` : '',
    task.agentFinalReport?.trim() ? `## Final Report\n${task.agentFinalReport.trim()}` : '',
    formatOutcomeSection(task.terminalOutcome),
    formatStepsSection(task.stepExecutions),
    commentLines.length > 0 ? `## Comments\n${commentLines.join('\n\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function collectTaskItems(dataSource: DataSource, projectId: UUID, onlyRefId?: string): Promise<DerivedProjectIndexItem[]> {
  if (!(await tableExists(dataSource, 'task_entity'))) return [];
  const tasks = (await dataSource
    .query(
      `SELECT id, title, type, status, input, output, agentFinalReport, terminalOutcome, stepExecutions
       FROM task_entity WHERE projectId = ?${onlyRefId ? ' AND id = ?' : ''}`,
      onlyRefId ? [projectId, onlyRefId] : [projectId],
    )
    .catch(() => [])) as TaskRow[];
  const hasComments = await tableExists(dataSource, 'task_comment_entity');
  const items: DerivedProjectIndexItem[] = [];
  for (const task of tasks) {
    const comments = hasComments
      ? ((await dataSource
          .query('SELECT authorName, authorType, body FROM task_comment_entity WHERE taskId = ? ORDER BY createdAt ASC', [task.id])
          .catch(() => [])) as TaskCommentRow[])
      : [];
    const content = formatTaskContent(task, comments);
    if (content.trim()) items.push({ origin: 'task', refId: task.id, name: `Task: ${task.title?.trim() || task.id.slice(0, 8)}`, content });
  }
  return items;
}

function toNativeMemoryItem(row: { id: string; path: string; payload: string }, onlyRefId?: string): DerivedProjectIndexItem | null {
  const refId = `native:${row.id}`;
  if (onlyRefId && refId !== onlyRefId) return null;
  const payload = parseJsonSafe(row.payload) as { title?: string; body?: string; path?: string } | null;
  const body = payload?.body?.trim() ?? '';
  if (!body) return null;
  const title = payload?.title?.trim() || payload?.path || row.path;
  return { origin: 'memory', refId, name: `Fact: ${title}`, content: `# ${title}\n\n${body}` };
}

async function collectNativeMemoryItems(dataSource: DataSource, projectId: UUID, onlyRefId?: string): Promise<DerivedProjectIndexItem[]> {
  if (!(await tableExists(dataSource, 'native_memories'))) return [];
  const rows = (await dataSource
    .query('SELECT id, path, payload FROM native_memories WHERE scope = ? AND deleted = 0', [`project:${projectId}`])
    .catch(() => [])) as Array<{ id: string; path: string; payload: string }>;
  return rows.map((row) => toNativeMemoryItem(row, onlyRefId)).filter((item): item is DerivedProjectIndexItem => item !== null);
}

async function collectCurationMemoryItems(dataSource: DataSource, projectId: UUID, onlyRefId?: string): Promise<DerivedProjectIndexItem[]> {
  if (!(await tableExists(dataSource, 'memory_curation_write_entity'))) return [];
  const rows = (await dataSource
    .query(
      `SELECT id, operation, request, result FROM memory_curation_write_entity
       WHERE scopeType = 'project' AND scopeId = ? AND status = 'completed' AND supersededByBatchId IS NULL${onlyRefId ? ' AND id = ?' : ''}`,
      onlyRefId ? [projectId, onlyRefId] : [projectId],
    )
    .catch(() => [])) as Array<{ id: string; operation: string; request: unknown; result: unknown }>;
  const items: DerivedProjectIndexItem[] = [];
  for (const row of rows) {
    const text = [extractMessageText(parseJsonSafe(row.request)), extractMessageText(parseJsonSafe(row.result))]
      .filter((part) => part.trim().length > 0)
      .join('\n\n');
    if (text.trim()) {
      items.push({ origin: 'memory', refId: row.id, name: `Memory: ${row.operation} ${row.id.slice(0, 8)}`, content: `# Project memory\n\n${text}` });
    }
  }
  return items;
}

export async function collectMemoryItems(dataSource: DataSource, projectId: UUID, onlyRefId?: string): Promise<DerivedProjectIndexItem[]> {
  const [nativeItems, curationItems] = await Promise.all([
    collectNativeMemoryItems(dataSource, projectId, onlyRefId),
    collectCurationMemoryItems(dataSource, projectId, onlyRefId),
  ]);
  return [...nativeItems, ...curationItems];
}

async function collectChronicleEntityItems(dataSource: DataSource, projectId: UUID, onlyRefId?: string): Promise<DerivedProjectIndexItem[]> {
  if (!(await tableExists(dataSource, 'chronicle_entity'))) return [];
  const rows = (await dataSource
    .query(
      `SELECT id, localDate, summary, entries FROM chronicle_entity WHERE scopeType = 'project' AND scopeId = ?${onlyRefId ? ' AND id = ?' : ''}`,
      onlyRefId ? [projectId, onlyRefId] : [projectId],
    )
    .catch(() => [])) as Array<{ id: string; localDate: string; summary: string; entries: unknown }>;
  return rows.flatMap((row) => {
    const entries = parseJsonSafe(row.entries);
    const entryText = Array.isArray(entries)
      ? entries
          .map((e) => (e && typeof e === 'object' && 'text' in e ? String((e as { text: unknown }).text ?? '') : String(e)))
          .filter((t) => t.trim().length > 0)
          .join('\n')
      : '';
    const content = [`# Chronicle ${row.localDate}`, row.summary?.trim() ?? '', entryText].filter((p) => p.trim().length > 0).join('\n\n');
    return content.trim() ? [{ origin: 'chronicle' as const, refId: row.id, name: `Chronicle: ${row.localDate}`, content }] : [];
  });
}

async function collectHistorySegmentItems(dataSource: DataSource, projectId: UUID, onlyRefId?: string): Promise<DerivedProjectIndexItem[]> {
  if (!(await tableExists(dataSource, 'history_capture_segment'))) return [];
  const rows = (await dataSource
    .query(
      `SELECT id, summary, title, localDate FROM history_capture_segment WHERE projectId = ?${onlyRefId ? ' AND id = ?' : ''}`,
      onlyRefId ? [projectId, onlyRefId] : [projectId],
    )
    .catch(() => [])) as Array<{ id: string; summary?: string | null; title?: string | null; localDate?: string | null }>;
  return rows.flatMap((row) => {
    const refId = `segment:${row.id}`;
    if (onlyRefId && refId !== onlyRefId) return [];
    const body = [row.title?.trim() ?? '', row.summary?.trim() ?? ''].filter(Boolean).join('\n\n');
    if (!body) return [];
    const label = row.localDate ? `History: ${row.localDate}` : `History: ${row.id.slice(0, 8)}`;
    return [{ origin: 'chronicle' as const, refId, name: label, content: `# ${label}\n\n${body}` }];
  });
}

export async function collectChronicleItems(dataSource: DataSource, projectId: UUID, onlyRefId?: string): Promise<DerivedProjectIndexItem[]> {
  const [chronicles, segments] = await Promise.all([
    collectChronicleEntityItems(dataSource, projectId, onlyRefId),
    collectHistorySegmentItems(dataSource, projectId, onlyRefId),
  ]);
  return [...chronicles, ...segments];
}

export async function collectItemsByOrigin(
  dataSource: DataSource,
  projectId: UUID,
  origins: readonly ProjectHistoryOrigin[],
  onlyRefId?: string,
): Promise<DerivedProjectIndexItem[]> {
  const items: DerivedProjectIndexItem[] = [];
  if (origins.includes('dotagents')) items.push(...(await collectDotAgentsItems(dataSource, projectId, onlyRefId)));
  if (origins.includes('conversation')) items.push(...(await collectConversationItems(dataSource, projectId, onlyRefId)));
  if (origins.includes('task')) items.push(...(await collectTaskItems(dataSource, projectId, onlyRefId)));
  if (origins.includes('memory')) items.push(...(await collectMemoryItems(dataSource, projectId, onlyRefId)));
  if (origins.includes('chronicle')) items.push(...(await collectChronicleItems(dataSource, projectId, onlyRefId)));
  return items;
}
