import { createHash } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, extname, join, posix } from 'node:path';
import type { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { DOTAGENTS_DIR, DOTAGENTS_LAYOUT, toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';
import type { DotAgentsSelfAuthoringItem, DotAgentsSelfAuthoringKind, DotAgentsSelfAuthoringSummary } from '../types';

export interface DotAgentsSnapshotEntry {
  kind: DotAgentsSelfAuthoringKind;
  path: string;
  hash: string;
  content: string | null;
}

export type DotAgentsSnapshot = Map<string, DotAgentsSnapshotEntry>;

const SNAPSHOT_DIRS: ReadonlyArray<{ dir: string; kind: DotAgentsSelfAuthoringKind }> = [
  { dir: DOTAGENTS_LAYOUT.toolsDir, kind: 'tool' },
  { dir: DOTAGENTS_LAYOUT.hooksDir, kind: 'hook' },
  { dir: DOTAGENTS_LAYOUT.skillsDir, kind: 'skill' },
  { dir: DOTAGENTS_LAYOUT.agentsDir, kind: 'agent' },
  { dir: DOTAGENTS_LAYOUT.linesDir, kind: 'line' },
];

const IGNORED_DIRECTORY_NAMES = new Set(['node_modules', '.sdk', '.git', 'conversations', 'tasks']);
const IGNORED_FILE_NAMES = new Set(['.DS_Store', 'Thumbs.db']);
const TEXT_EXTENSIONS = new Set(['.ts', '.mts', '.js', '.mjs', '.cjs', '.md', '.yaml', '.yml', '.json', '.txt']);

const SCRIPT_EXTENSIONS = new Set(['.ts', '.mts']);
const TOOL_CALL_EVENT_TYPES = new Set(['tool.call.started', 'tool.call.completed', 'tool.call.failed']);
const MAX_SNAPSHOT_TEXT_BYTES = 256 * 1024;

function decodeSnapshotContent(fileName: string, bytes: Buffer): string | null {
  const extension = extname(fileName).toLowerCase();
  const isReadableText = TEXT_EXTENSIONS.has(extension) && bytes.byteLength <= MAX_SNAPSHOT_TEXT_BYTES;
  return isReadableText ? bytes.toString('utf8') : null;
}

async function recordSnapshotFile(
  absoluteDir: string,
  relativePrefix: string,
  fileName: string,
  kind: DotAgentsSelfAuthoringKind,
  result: DotAgentsSnapshot,
): Promise<void> {
  if (IGNORED_FILE_NAMES.has(fileName)) return;
  const bytes = await readFile(join(absoluteDir, fileName)).catch(() => null);
  if (!bytes) return;

  const relativePath = posix.join(relativePrefix, fileName);
  const hash = createHash('sha256').update(bytes).digest('hex');
  result.set(relativePath, { kind, path: relativePath, hash, content: decodeSnapshotContent(fileName, bytes) });
}

async function processCategoryEntry(
  absoluteDir: string,
  relativePrefix: string,
  entry: Dirent,
  kind: DotAgentsSelfAuthoringKind,
  result: DotAgentsSnapshot,
): Promise<void> {
  if (entry.isDirectory()) {
    if (!IGNORED_DIRECTORY_NAMES.has(entry.name)) {
      await walkCategoryFiles(join(absoluteDir, entry.name), posix.join(relativePrefix, entry.name), kind, result);
    }
    return;
  }
  if (entry.isFile()) {
    await recordSnapshotFile(absoluteDir, relativePrefix, entry.name, kind, result);
  }
}

async function walkCategoryFiles(absoluteDir: string, relativePrefix: string, kind: DotAgentsSelfAuthoringKind, result: DotAgentsSnapshot): Promise<void> {
  const entries = await readdir(absoluteDir, { withFileTypes: true }).catch(() => null);
  if (!entries) return;

  for (const entry of entries) {
    await processCategoryEntry(absoluteDir, relativePrefix, entry, kind, result);
  }
}

/** Captures a content-hashed snapshot of self-authorable resources under `{cwd}/.agents/`. */
export async function snapshotDotAgents(cwd: string): Promise<DotAgentsSnapshot> {
  const snapshot: DotAgentsSnapshot = new Map();
  const agentsRoot = join(cwd, DOTAGENTS_DIR);

  for (const category of SNAPSHOT_DIRS) {
    await walkCategoryFiles(join(agentsRoot, category.dir), posix.join(DOTAGENTS_DIR, category.dir), category.kind, snapshot);
  }

  return snapshot;
}

export interface DotAgentsSnapshotDiff {
  created: DotAgentsSelfAuthoringItem[];
  modified: DotAgentsSelfAuthoringItem[];
  createdEntries: DotAgentsSnapshotEntry[];
}

export function diffDotAgentsSnapshots(before: DotAgentsSnapshot, after: DotAgentsSnapshot): DotAgentsSnapshotDiff {
  const createdEntries: DotAgentsSnapshotEntry[] = [];
  const modified: DotAgentsSelfAuthoringItem[] = [];

  for (const [relativePath, entry] of after.entries()) {
    const previous = before.get(relativePath);
    if (!previous) {
      createdEntries.push(entry);
    } else if (previous.hash !== entry.hash) {
      modified.push({ kind: entry.kind, path: entry.path });
    }
  }

  createdEntries.sort((left, right) => left.path.localeCompare(right.path));
  modified.sort((left, right) => left.path.localeCompare(right.path));

  return {
    created: createdEntries.map((entry) => ({ kind: entry.kind, path: entry.path })),
    modified,
    createdEntries,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function extractDeclaredName(source: string | null): string | null {
  if (!source) return null;
  const match = /\bname\s*:\s*['"`]([A-Za-z0-9_.:/-]+)['"`]/.exec(source);
  return match?.[1] ?? null;
}

function isTestOrPrivateStem(fileStem: string): boolean {
  if (!fileStem || fileStem.startsWith('_')) return true;
  return fileStem.endsWith('.test') || fileStem.endsWith('.spec');
}

function resolveAuthoringScriptStem(entry: DotAgentsSnapshotEntry, expectedKind: DotAgentsSelfAuthoringKind): string | null {
  if (entry.kind !== expectedKind) return null;
  const extension = extname(entry.path).toLowerCase();
  if (!SCRIPT_EXTENSIONS.has(extension)) return null;
  const fileStem = basename(entry.path, extension);
  return isTestOrPrivateStem(fileStem) ? null : fileStem;
}

function registerCreatedToolCandidate(aliasToCanonical: Map<string, string>, entry: DotAgentsSnapshotEntry): void {
  const fileStem = resolveAuthoringScriptStem(entry, 'tool');
  if (!fileStem || fileStem === 'index') return;

  const canonical = extractDeclaredName(entry.content) ?? fileStem;
  aliasToCanonical.set(canonical.toLowerCase(), canonical);
  aliasToCanonical.set(fileStem.toLowerCase(), canonical);
}

function extractCreatedToolCandidates(createdEntries: DotAgentsSnapshotEntry[]): Map<string, string> {
  const aliasToCanonical = new Map<string, string>();
  for (const entry of createdEntries) {
    registerCreatedToolCandidate(aliasToCanonical, entry);
  }
  return aliasToCanonical;
}

const HOOKS_PREFIX = `${DOTAGENTS_DIR}/${DOTAGENTS_LAYOUT.hooksDir}/`;

function resolveHookFolder(entryPath: string): string | null {
  const relativeUnderHooks = entryPath.startsWith(HOOKS_PREFIX) ? entryPath.slice(HOOKS_PREFIX.length) : entryPath;
  const segments = relativeUnderHooks.split('/');
  return segments.length >= 2 ? segments[0] : null;
}

function registerHookAliases(aliasToCanonical: Map<string, string>, folder: string | null, slug: string, fileStem: string): void {
  const canonical = folder ? `${folder}/${slug}` : slug;
  aliasToCanonical.set(canonical.toLowerCase(), canonical);
  if (folder) {
    aliasToCanonical.set(`${folder}/${fileStem}`.toLowerCase(), canonical);
  }
  aliasToCanonical.set(slug.toLowerCase(), canonical);
  aliasToCanonical.set(fileStem.toLowerCase(), canonical);
}

function registerCreatedHookCandidate(aliasToCanonical: Map<string, string>, entry: DotAgentsSnapshotEntry): void {
  const fileStem = resolveAuthoringScriptStem(entry, 'hook');
  if (!fileStem) return;

  const folder = resolveHookFolder(entry.path);
  const slug = extractDeclaredName(entry.content) ?? fileStem;
  registerHookAliases(aliasToCanonical, folder, slug, fileStem);
}

function extractCreatedHookCandidates(createdEntries: DotAgentsSnapshotEntry[]): Map<string, string> {
  const aliasToCanonical = new Map<string, string>();
  for (const entry of createdEntries) {
    registerCreatedHookCandidate(aliasToCanonical, entry);
  }
  return aliasToCanonical;
}

function readTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function resolveEventToolName(payload: Record<string, unknown>): string | null {
  if (typeof payload.toolName === 'string') return payload.toolName;
  return typeof payload.name === 'string' ? payload.name : null;
}

const CODE_MODE_TOOL_CALL_RE = /\btools\.([A-Za-z0-9_]+)\s*\(/g;

function extractCodeModeToolNames(code: string): string[] {
  const names: string[] = [];
  CODE_MODE_TOOL_CALL_RE.lastIndex = 0;
  for (const match of code.matchAll(CODE_MODE_TOOL_CALL_RE)) {
    if (match[1]) names.push(match[1]);
  }
  return names;
}

function isCodeModePayloadInput(input: Record<string, unknown> | null): boolean {
  if (!input) return false;
  return input.code_mode === true || (typeof input.code === 'string' && !readTrimmedString(input.name));
}

function collectCodeModeNames(toolName: string, input: Record<string, unknown> | null): string[] {
  const code = readTrimmedString(input?.code);
  return code ? [toolName, ...extractCodeModeToolNames(code)] : [toolName];
}

function collectInnerToolName(toolName: string, input: Record<string, unknown> | null): string[] {
  const inner = readTrimmedString(input?.name);
  return inner ? [toolName, inner] : [toolName];
}

function collectExecuteToolsNames(toolName: string, input: Record<string, unknown> | null): string[] {
  return isCodeModePayloadInput(input) ? collectCodeModeNames(toolName, input) : collectInnerToolName(toolName, input);
}

const TOOL_NAME_COLLECTORS = new Map<string, (toolName: string, input: Record<string, unknown> | null) => string[]>([
  ['execute_tools', collectExecuteToolsNames],
  ['execute_tool', collectInnerToolName],
  ['execute', collectCodeModeNames],
]);

function collectToolNamesFromPayload(payload: Record<string, unknown>): string[] {
  const toolName = resolveEventToolName(payload);
  if (!toolName) return [];
  const collector = TOOL_NAME_COLLECTORS.get(toolName);
  if (!collector) return [toolName];
  const input = asRecord(payload.input) ?? asRecord(payload.args);
  return collector(toolName, input);
}

function extractToolNamesFromEvent(event: TraceEventEntity): string[] {
  if (!TOOL_CALL_EVENT_TYPES.has(event.type)) return [];
  const payload = asRecord(event.payload);
  return payload ? collectToolNamesFromPayload(payload) : [];
}

function pushNonEmptyRef(refs: string[], candidate: unknown): void {
  const value = readTrimmedString(candidate);
  if (value) refs.push(value);
}

function collectInspectionHookRefs(payload: Record<string, unknown>, refs: string[]): void {
  const metadata = asRecord(payload.metadata);
  const inspection = asRecord(metadata?.inspection);
  if (!inspection) return;
  pushNonEmptyRef(refs, inspection.hookRef);
  pushNonEmptyRef(refs, inspection.hookName);
}

function extractHookRefsFromEvent(event: TraceEventEntity): string[] {
  if (!event.type.startsWith('hook.') || event.type === 'hook.action.skipped') {
    return [];
  }
  const payload = asRecord(event.payload);
  if (!payload) return [];

  const refs: string[] = [];
  pushNonEmptyRef(refs, payload.actionId);
  pushNonEmptyRef(refs, payload.tieBreak);
  collectInspectionHookRefs(payload, refs);
  return refs;
}

function collectMatchedCandidates(candidates: Map<string, string>, rawRefs: string[], matched: Set<string>): void {
  for (const ref of rawRefs) {
    const canonical = candidates.get(ref.toLowerCase());
    if (canonical) matched.add(canonical);
  }
}

function processSelfAuthoringEvent(
  event: TraceEventEntity,
  toolCandidates: Map<string, string>,
  hookCandidates: Map<string, string>,
  invokedTools: Set<string>,
  triggeredHooks: Set<string>,
): void {
  if (toolCandidates.size > 0) {
    collectMatchedCandidates(toolCandidates, extractToolNamesFromEvent(event), invokedTools);
  }
  if (hookCandidates.size > 0) {
    collectMatchedCandidates(hookCandidates, extractHookRefsFromEvent(event), triggeredHooks);
  }
}

interface ControlPlaneTracking {
  created: Map<string, DotAgentsSelfAuthoringItem>;
  modified: Map<string, DotAgentsSelfAuthoringItem>;
  diffCreatedSlugs: Map<DotAgentsSelfAuthoringKind, Set<string>>;
  createdLineNameById: Map<string, string>;
  invokedTools: Set<string>;
}

const CODE_MODE_CONTROL_PLANE_RE =
  /\btools\.(create_agent|update_agent|create_line|create_line_workflow|update_line|create_station|create_parallel_station|add_parallel_station|create_skill|create_task)\s*\(\s*\{/g;

function extractDiffResourceSlug(item: DotAgentsSelfAuthoringItem): string | null {
  const segments = item.path.split('/');
  if (segments.length < 3) return null;
  const raw = segments.length >= 4 ? segments[2] : basename(segments[2], extname(segments[2]));
  return raw ? toDotAgentsSlug(raw) : null;
}

function collectDiffCreatedSlugs(created: DotAgentsSelfAuthoringItem[]): Map<DotAgentsSelfAuthoringKind, Set<string>> {
  const byKind = new Map<DotAgentsSelfAuthoringKind, Set<string>>();
  for (const item of created) {
    const slug = extractDiffResourceSlug(item);
    if (!slug) continue;
    const bucket = byKind.get(item.kind) ?? new Set<string>();
    bucket.add(slug);
    byKind.set(item.kind, bucket);
  }
  return byKind;
}

function indexStartedToolInputs(events: TraceEventEntity[]): Map<string, Record<string, unknown>> {
  const byCallId = new Map<string, Record<string, unknown>>();
  for (const event of events) {
    if (event.type !== 'tool.call.started') continue;
    const payload = asRecord(event.payload);
    if (!payload) continue;
    const callId = readTrimmedString(event.toolCallId) ?? readTrimmedString(payload.toolCallId);
    const input = asRecord(payload.input) ?? asRecord(payload.args);
    if (callId && input) byCallId.set(callId, input);
  }
  return byCallId;
}

function isFailedToolOutput(output: unknown): boolean {
  const record = asRecord(output);
  if (!record) return false;
  return record.ok === false || record.success === false || (typeof record.error === 'string' && record.error.trim().length > 0);
}

function extractNestedArgs(envelope: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!envelope) return null;
  return asRecord(envelope.args) ?? asRecord(envelope.arguments) ?? asRecord(envelope.parameters) ?? asRecord(envelope.input) ?? envelope;
}

function readFirstTrimmedString(candidates: readonly unknown[]): string | null {
  for (const candidate of candidates) {
    const value = readTrimmedString(candidate);
    if (value) return value;
  }
  return null;
}

function readEventCallInput(
  event: TraceEventEntity,
  payload: Record<string, unknown>,
  startedInputs: Map<string, Record<string, unknown>>,
): Record<string, unknown> | null {
  const inline = asRecord(payload.input) ?? asRecord(payload.args);
  if (inline) return inline;
  const callId = readFirstTrimmedString([event.toolCallId, payload.toolCallId]);
  return callId ? (startedInputs.get(callId) ?? null) : null;
}

function unwrapToolInvocation(
  rawToolName: string,
  directInput: Record<string, unknown> | null,
  rawOutput: unknown,
): { toolName: string; args: Record<string, unknown> | null; output: Record<string, unknown> | null } | null {
  const output = asRecord(rawOutput);
  if (rawToolName === 'execute_tools') {
    if (isCodeModePayloadInput(directInput)) {
      return { toolName: 'execute_tools:code_mode', args: directInput, output };
    }
    const innerName = readTrimmedString(directInput?.name);
    return innerName ? { toolName: innerName, args: extractNestedArgs(directInput), output } : null;
  }
  if (rawToolName === 'execute_tool') {
    const innerName = readTrimmedString(directInput?.name);
    return innerName ? { toolName: innerName, args: extractNestedArgs(directInput), output } : null;
  }
  return { toolName: rawToolName, args: directInput, output };
}

function resolveCompletedToolInvocation(
  event: TraceEventEntity,
  startedInputs: Map<string, Record<string, unknown>>,
): { toolName: string; args: Record<string, unknown> | null; output: Record<string, unknown> | null } | null {
  if (event.type !== 'tool.call.completed') return null;
  const payload = asRecord(event.payload);
  if (!payload) return null;
  const rawOutput = payload.output ?? payload.result;
  if (isFailedToolOutput(rawOutput)) return null;

  const rawToolName = resolveEventToolName(payload);
  if (!rawToolName) return null;
  return unwrapToolInvocation(rawToolName, readEventCallInput(event, payload, startedInputs), rawOutput);
}

function findNestedResourceRecord(output: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!output) return null;
  for (const key of ['agent', 'line', 'agency', 'skill', 'station']) {
    const nested = asRecord(output[key]);
    if (nested) return nested;
  }
  return null;
}

const EMPTY_RECORD: Record<string, unknown> = {};

function pickResourceRef(args: Record<string, unknown> | null, output: Record<string, unknown> | null, fallback: string): string {
  const arg = args ?? EMPTY_RECORD;
  const out = output ?? EMPTY_RECORD;
  const nested = findNestedResourceRecord(output) ?? EMPTY_RECORD;
  const found = readFirstTrimmedString([out.name, nested.name, arg.name, out.id, nested.id, arg.id, arg.agentId, arg.lineId, arg.agencyId]);
  return found ?? fallback;
}

function addCreatedDbResource(tracking: ControlPlaneTracking, kind: DotAgentsSelfAuthoringKind, ref: string, id?: string | null): void {
  const slug = toDotAgentsSlug(ref);
  if (slug && tracking.diffCreatedSlugs.get(kind)?.has(slug)) return;
  const path = `db:${kind}/${ref}`;
  const key = `${kind}:${path.toLowerCase()}`;
  if (!tracking.created.has(key)) {
    tracking.created.set(key, { kind, path });
  }
  if (kind === 'line' && id) {
    tracking.createdLineNameById.set(id, ref);
  }
}

function addModifiedDbResource(tracking: ControlPlaneTracking, kind: DotAgentsSelfAuthoringKind, path: string): void {
  const key = `${kind}:${path.toLowerCase()}`;
  if (tracking.created.has(key) || tracking.modified.has(key)) return;
  tracking.modified.set(key, { kind, path });
}

function recordStationMutation(tracking: ControlPlaneTracking, args: Record<string, unknown> | null, output: Record<string, unknown> | null): void {
  const arg = args ?? EMPTY_RECORD;
  const out = output ?? EMPTY_RECORD;
  const lineRef = readFirstTrimmedString([arg.lineId, arg.agencyId, out.agencyId]);
  const stationRef = pickResourceRef(args, output, 'station');
  const resolvedLine = lineRef ? (tracking.createdLineNameById.get(lineRef) ?? lineRef) : null;
  const path = resolvedLine ? `db:line/${resolvedLine}/station/${stationRef}` : `db:line/station/${stationRef}`;
  addModifiedDbResource(tracking, 'line', path);
}

function extractOutputLineId(output: Record<string, unknown> | null): string | null {
  if (!output) return null;
  const nested = findNestedResourceRecord(output) ?? asRecord(output.task) ?? asRecord(output.result) ?? EMPTY_RECORD;
  return readFirstTrimmedString([output.agencyId, output.lineId, nested.agencyId, nested.lineId]);
}

function recordLineTaskInvocation(tracking: ControlPlaneTracking, args: Record<string, unknown> | null, output: Record<string, unknown> | null): void {
  const arg = args ?? EMPTY_RECORD;
  const lineId = readFirstTrimmedString([extractOutputLineId(output), arg.agencyId, arg.lineId]);
  if (!lineId && readTrimmedString(arg.type) !== 'agency') return;
  const resolved = lineId ? (tracking.createdLineNameById.get(lineId) ?? lineId) : 'agency-task';
  tracking.invokedTools.add(`line:${resolved}`);
}

function readNamedEntries(value: unknown): Array<{ name: string; id: string | null }> {
  if (!Array.isArray(value)) return [];
  const items: Array<{ name: string; id: string | null }> = [];
  for (const entry of value) {
    if (typeof entry === 'string') {
      const trimmed = readTrimmedString(entry);
      if (trimmed) items.push({ name: trimmed, id: null });
      continue;
    }
    const record = asRecord(entry);
    if (!record || record.created === false || record.reused === true) continue;
    const name = readFirstTrimmedString([record.name, record.id]);
    if (name) items.push({ name, id: readTrimmedString(record.id) });
  }
  return items;
}

const WORKFLOW_AGENT_OUTPUT_KEYS = ['createdAgents', 'agents'] as const;
const WORKFLOW_STATION_OUTPUT_KEYS = ['createdStations', 'stations', 'steps'] as const;
const WORKFLOW_STATION_ARG_KEYS = ['stations', 'steps'] as const;

function firstDefinedValue(record: Record<string, unknown> | null, keys: readonly string[]): unknown {
  if (!record) return undefined;
  const key = keys.find((candidate) => record[candidate] !== undefined && record[candidate] !== null);
  return key !== undefined ? record[key] : undefined;
}

function firstDefinedArray(record: Record<string, unknown> | null, keys: readonly string[]): unknown[] {
  if (!record) return [];
  const key = keys.find((candidate) => Array.isArray(record[candidate]));
  return key !== undefined ? (record[key] as unknown[]) : [];
}

function extractInlineStationAgent(station: unknown): { name: string; id: string | null } | null {
  const stationRecord = asRecord(station);
  const agent = stationRecord ? asRecord(stationRecord.agent) : null;
  if (!agent) return null;
  const name = readTrimmedString(agent.name);
  return name ? { name, id: readTrimmedString(agent.id) } : null;
}

function collectInlineStationAgents(args: Record<string, unknown> | null): Array<{ name: string; id: string | null }> {
  const inlineAgents: Array<{ name: string; id: string | null }> = [];
  for (const station of firstDefinedArray(args, WORKFLOW_STATION_ARG_KEYS)) {
    const agent = extractInlineStationAgent(station);
    if (agent) inlineAgents.push(agent);
  }
  return inlineAgents;
}

function collectWorkflowAgents(args: Record<string, unknown> | null, output: Record<string, unknown> | null): Array<{ name: string; id: string | null }> {
  const fromOutput = readNamedEntries(firstDefinedValue(output, WORKFLOW_AGENT_OUTPUT_KEYS));
  if (fromOutput.length > 0) return fromOutput;
  const fromArgs = readNamedEntries(args ? args.agents : undefined);
  if (fromArgs.length > 0) return fromArgs;
  return collectInlineStationAgents(args);
}

function collectWorkflowStations(args: Record<string, unknown> | null, output: Record<string, unknown> | null): Array<{ name: string; id: string | null }> {
  const fromOutput = readNamedEntries(firstDefinedValue(output, WORKFLOW_STATION_OUTPUT_KEYS));
  if (fromOutput.length > 0) return fromOutput;
  return readNamedEntries(firstDefinedValue(args, WORKFLOW_STATION_ARG_KEYS));
}

function recordLineWorkflowCreation(tracking: ControlPlaneTracking, args: Record<string, unknown> | null, output: Record<string, unknown> | null): void {
  const arg = args ?? EMPTY_RECORD;
  const out = output ?? EMPTY_RECORD;
  const nestedLine = asRecord(out.line) ?? asRecord(out.agency) ?? EMPTY_RECORD;
  const lineId = readFirstTrimmedString([out.lineId, out.agencyId, nestedLine.id, out.id]);
  const lineRef = readFirstTrimmedString([out.lineName, out.name, nestedLine.name, arg.lineName, arg.name, lineId]) ?? 'line';
  addCreatedDbResource(tracking, 'line', lineRef, lineId);

  for (const agent of collectWorkflowAgents(args, output)) {
    addCreatedDbResource(tracking, 'agent', agent.name, agent.id);
  }
  for (const station of collectWorkflowStations(args, output)) {
    addModifiedDbResource(tracking, 'line', `db:line/${lineRef}/station/${station.name}`);
  }
}

type ControlPlaneHandler = (tracking: ControlPlaneTracking, args: Record<string, unknown> | null, output: Record<string, unknown> | null) => void;

const CONTROL_PLANE_HANDLERS = new Map<string, ControlPlaneHandler>([
  ['create_agent', (tracking, args, output) => addCreatedDbResource(tracking, 'agent', pickResourceRef(args, output, 'agent'), readTrimmedString(output?.id))],
  ['update_agent', (tracking, args, output) => addModifiedDbResource(tracking, 'agent', `db:agent/${pickResourceRef(args, output, 'agent')}`)],
  ['create_line', (tracking, args, output) => addCreatedDbResource(tracking, 'line', pickResourceRef(args, output, 'line'), readTrimmedString(output?.id))],
  ['create_line_workflow', recordLineWorkflowCreation],
  ['update_line', (tracking, args, output) => addModifiedDbResource(tracking, 'line', `db:line/${pickResourceRef(args, output, 'line')}`)],
  ['create_station', recordStationMutation],
  ['create_parallel_station', recordStationMutation],
  ['add_parallel_station', recordStationMutation],
  ['create_skill', (tracking, args, output) => addCreatedDbResource(tracking, 'skill', pickResourceRef(args, output, 'skill'), readTrimmedString(output?.id))],
  ['create_task', recordLineTaskInvocation],
]);

function applyControlPlaneMutation(
  tracking: ControlPlaneTracking,
  toolName: string,
  args: Record<string, unknown> | null,
  output: Record<string, unknown> | null,
): void {
  CONTROL_PLANE_HANDLERS.get(toolName)?.(tracking, args, output);
}

function extractLiteralField(snippet: string, field: string): string | null {
  const match = new RegExp(`\\b${field}\\s*:\\s*['"\`]([^'"\`]+)['"\`]`).exec(snippet);
  return readTrimmedString(match?.[1]);
}

function extractAssignedLiteral(code: string, identifier: string): string | null {
  const match = new RegExp(`\\b${identifier}\\s*=\\s*['"\`]([^'"\`]+)['"\`]`).exec(code);
  return readTrimmedString(match?.[1]);
}

function skipQuotedSegment(code: string, startIndex: number, limit: number): number {
  const quote = code[startIndex];
  for (let i = startIndex + 1; i < limit; i += 1) {
    if (code[i] === '\\') i += 1;
    else if (code[i] === quote) return i;
  }
  return limit;
}

function extractObjectSnippet(code: string, startIndex: number): string {
  const limit = Math.min(code.length, startIndex + 16_000);
  let depth = 1;
  for (let i = startIndex; i < limit; i += 1) {
    const ch = code[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipQuotedSegment(code, i, limit);
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return code.slice(startIndex, i);
    }
  }
  return code.slice(startIndex, limit);
}

function extractArrayLiteralSection(snippet: string, field: string): string | null {
  const match = new RegExp(`\\b${field}\\s*:\\s*\\[`).exec(snippet);
  if (!match) return null;
  const startIndex = match.index + match[0].length;
  let depth = 1;
  for (let i = startIndex; i < snippet.length; i += 1) {
    const ch = snippet[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipQuotedSegment(snippet, i, snippet.length);
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return snippet.slice(startIndex, i);
    }
  }
  return snippet.slice(startIndex);
}

const QUOTE_CHARS = new Set(["'", '"', '`']);
const OPEN_BRACKETS = new Set(['{', '[']);
const CLOSE_BRACKETS = new Set(['}', ']']);
const AGENCY_TASK_SNIPPET_RE = /\b(?:agencyId|lineId)\b|type\s*:\s*['"`]agency['"`]/;

function isQuoteChar(ch: string): boolean {
  return QUOTE_CHARS.has(ch);
}

interface ObjectSplitState {
  depth: number;
  start: number;
  elements: string[];
}

function openObjectElement(index: number, state: ObjectSplitState): void {
  if (state.depth === 0) state.start = index + 1;
  state.depth += 1;
}

function closeObjectElement(section: string, index: number, state: ObjectSplitState): void {
  state.depth -= 1;
  if (state.depth === 0 && state.start >= 0) {
    state.elements.push(section.slice(state.start, index));
    state.start = -1;
  }
}

function stepObjectSplitChar(section: string, index: number, state: ObjectSplitState): number {
  const ch = section[index];
  if (isQuoteChar(ch)) return skipQuotedSegment(section, index, section.length);
  if (ch === '{') openObjectElement(index, state);
  else if (ch === '}') closeObjectElement(section, index, state);
  return index;
}

function splitTopLevelObjectElements(section: string): string[] {
  const state: ObjectSplitState = { depth: 0, start: -1, elements: [] };
  for (let i = 0; i < section.length; i += 1) {
    i = stepObjectSplitChar(section, i, state);
  }
  return state.elements;
}

function extractInlineAgentName(elementSnippet: string): string | null {
  const match = /\bagent\s*:\s*\{/.exec(elementSnippet);
  if (!match) return null;
  const agentSnippet = extractObjectSnippet(elementSnippet, match.index + match[0].length);
  return extractTopLevelLiteralField(agentSnippet, 'name');
}

function extractObjectNamesFromArraySection(section: string | null, includeInlineAgent = false): Array<Record<string, unknown>> {
  if (!section) return [];
  const items: Array<Record<string, unknown>> = [];
  for (const element of splitTopLevelObjectElements(section)) {
    const name = extractTopLevelLiteralField(element, 'name');
    const inlineAgentName = includeInlineAgent ? extractInlineAgentName(element) : null;
    if (!name && !inlineAgentName) continue;
    const item: Record<string, unknown> = {};
    if (name) item.name = name;
    if (inlineAgentName) item.agent = { name: inlineAgentName };
    items.push(item);
  }
  return items;
}

interface TopLevelScanState {
  depth: number;
  topLevel: string;
}

function scanQuotedTopLevel(snippet: string, index: number, state: TopLevelScanState): number {
  const end = skipQuotedSegment(snippet, index, snippet.length);
  if (state.depth === 0) state.topLevel += snippet.slice(index, end + 1);
  return end;
}

function stepTopLevelScanChar(snippet: string, index: number, state: TopLevelScanState): number {
  const ch = snippet[index];
  if (isQuoteChar(ch)) return scanQuotedTopLevel(snippet, index, state);
  if (OPEN_BRACKETS.has(ch)) {
    state.depth += 1;
    return index;
  }
  if (CLOSE_BRACKETS.has(ch)) {
    state.depth = Math.max(0, state.depth - 1);
    return index;
  }
  if (state.depth === 0) state.topLevel += ch;
  return index;
}

function extractTopLevelLiteralField(snippet: string, field: string): string | null {
  const state: TopLevelScanState = { depth: 0, topLevel: '' };
  for (let i = 0; i < snippet.length; i += 1) {
    i = stepTopLevelScanChar(snippet, i, state);
  }
  return extractLiteralField(state.topLevel, field) ?? extractLiteralField(snippet, field);
}

function hasWorkflowOutputHints(output: Record<string, unknown> | null): boolean {
  if (!output) return false;
  return Boolean(output.lineId || output.agencyId || output.line || output.stations || output.createdStations || output.agents || output.createdAgents);
}

function extractCodeModeLiteralName(toolName: string, snippet: string): string | null {
  return toolName === 'create_line_workflow' ? extractTopLevelLiteralField(snippet, 'name') : extractLiteralField(snippet, 'name');
}

function resolveCodeModeLineId(snippet: string, code: string, output: Record<string, unknown> | null, isAgencyTask: boolean): string | null {
  const literalLineId = readFirstTrimmedString([extractLiteralField(snippet, 'lineId'), extractLiteralField(snippet, 'agencyId')]);
  if (literalLineId || !isAgencyTask) return literalLineId;
  return readFirstTrimmedString([extractOutputLineId(output), extractAssignedLiteral(code, 'lineId'), extractAssignedLiteral(code, 'agencyId')]);
}

function createBaseCodeModeArgs(
  toolName: string,
  snippet: string,
  code: string,
  output: Record<string, unknown> | null,
  isAgencyTask: boolean,
): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  const literalName = extractCodeModeLiteralName(toolName, snippet);
  const resolvedLineId = resolveCodeModeLineId(snippet, code, output, isAgencyTask);
  if (literalName) args.name = literalName;
  if (resolvedLineId) args.lineId = resolvedLineId;
  if (isAgencyTask) args.type = 'agency';
  return args;
}

function attachWorkflowCodeModeArgs(args: Record<string, unknown>, snippet: string): void {
  const agents = extractObjectNamesFromArraySection(extractArrayLiteralSection(snippet, 'agents'));
  const stationsSection = extractArrayLiteralSection(snippet, 'stations') ?? extractArrayLiteralSection(snippet, 'steps');
  const stations = extractObjectNamesFromArraySection(stationsSection, true);
  if (agents.length > 0) args.agents = agents;
  if (stations.length > 0) args.stations = stations;
}

function shouldPassCodeModeOutput(toolName: string, isAgencyTask: boolean, output: Record<string, unknown> | null): boolean {
  if (isAgencyTask) return true;
  return toolName === 'create_line_workflow' && hasWorkflowOutputHints(output);
}

function buildCodeModeArgs(
  toolName: string,
  snippet: string,
  code: string,
  output: Record<string, unknown> | null,
): { args: Record<string, unknown>; passOutput: boolean } {
  const isAgencyTask = toolName === 'create_task' && AGENCY_TASK_SNIPPET_RE.test(snippet);
  const args = createBaseCodeModeArgs(toolName, snippet, code, output, isAgencyTask);
  if (toolName === 'create_line_workflow') attachWorkflowCodeModeArgs(args, snippet);
  return { args, passOutput: shouldPassCodeModeOutput(toolName, isAgencyTask, output) };
}

function applyCodeModeControlPlaneCalls(tracking: ControlPlaneTracking, code: string, output: Record<string, unknown> | null): void {
  CODE_MODE_CONTROL_PLANE_RE.lastIndex = 0;
  for (const match of code.matchAll(CODE_MODE_CONTROL_PLANE_RE)) {
    const toolName = match[1];
    const startIndex = (match.index ?? 0) + match[0].length;
    const snippet = extractObjectSnippet(code, startIndex);
    const { args, passOutput } = buildCodeModeArgs(toolName, snippet, code, output);
    applyControlPlaneMutation(tracking, toolName, args, passOutput ? output : null);
  }
}

function processControlPlaneEvent(event: TraceEventEntity, startedInputs: Map<string, Record<string, unknown>>, tracking: ControlPlaneTracking): void {
  const invocation = resolveCompletedToolInvocation(event, startedInputs);
  if (!invocation) return;
  if (invocation.toolName === 'execute' || invocation.toolName === 'execute_tools:code_mode') {
    const code = readTrimmedString(invocation.args?.code);
    if (code) applyCodeModeControlPlaneCalls(tracking, code, invocation.output);
    return;
  }
  applyControlPlaneMutation(tracking, invocation.toolName, invocation.args, invocation.output);
}

function mergeSelfAuthoringItems(base: DotAgentsSelfAuthoringItem[], extra: Map<string, DotAgentsSelfAuthoringItem>): DotAgentsSelfAuthoringItem[] {
  const merged = [...base, ...extra.values()];
  merged.sort((left, right) => left.path.localeCompare(right.path));
  return merged;
}

function recordInvokedChildLines(tracking: ControlPlaneTracking, childTraces: ReadonlyArray<{ agencyId?: string | null }>): void {
  let recordedConcreteLine = false;
  for (const child of childTraces) {
    const agencyId = readTrimmedString(child.agencyId);
    if (!agencyId) continue;
    const resolved = tracking.createdLineNameById.get(agencyId) ?? agencyId;
    tracking.invokedTools.add(`line:${resolved}`);
    recordedConcreteLine = true;
  }
  if (recordedConcreteLine) {
    tracking.invokedTools.delete('line:agency-task');
  }
}

export function buildSelfAuthoringSummary(
  diff: DotAgentsSnapshotDiff,
  events: TraceEventEntity[],
  childTraces: ReadonlyArray<{ agencyId?: string | null }> = [],
): DotAgentsSelfAuthoringSummary {
  const toolCandidates = extractCreatedToolCandidates(diff.createdEntries);
  const hookCandidates = extractCreatedHookCandidates(diff.createdEntries);
  const invokedTools = new Set<string>();
  const triggeredHooks = new Set<string>();
  const startedInputs = indexStartedToolInputs(events);
  const controlPlane: ControlPlaneTracking = {
    created: new Map(),
    modified: new Map(),
    diffCreatedSlugs: collectDiffCreatedSlugs(diff.created),
    createdLineNameById: new Map(),
    invokedTools,
  };

  for (const event of events) {
    processSelfAuthoringEvent(event, toolCandidates, hookCandidates, invokedTools, triggeredHooks);
    processControlPlaneEvent(event, startedInputs, controlPlane);
  }
  recordInvokedChildLines(controlPlane, childTraces);

  return {
    created: mergeSelfAuthoringItems(diff.created, controlPlane.created),
    modified: mergeSelfAuthoringItems(diff.modified, controlPlane.modified),
    invokedCreatedTools: [...invokedTools],
    triggeredCreatedHooks: [...triggeredHooks],
  };
}
