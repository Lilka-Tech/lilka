import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve } from 'node:path';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import type { StepPreCheckConfig } from '@/server/shared/types/agency.type';
import { type ExecFileError, ExecFileErrorCode } from '@/server/shared/types/exec-file.type';

export const HANDOFF_FIELD_MAX_BYTES = 6 * 1024;
export const WORKSPACE_DIFF_MAX_BYTES = 20 * 1024;
export const WORKSPACE_SUMMARY_MAX_BYTES = 4 * 1024;
export const WORKSPACE_ARTIFACT_PREVIEW_MAX_BYTES = 20 * 1024;
export const PRECHECK_OUTPUT_MAX_BYTES = 12 * 1024;
export const DEFAULT_PRECHECK_TIMEOUT_MS = 60_000;
export const DEFAULT_AUTO_PRECHECK_TIMEOUT_MS = 90_000;
export const MIN_PRECHECK_TIMEOUT_MS = 1_000;
export const MAX_PRECHECK_TIMEOUT_MS = 1_800_000;

const MAX_AUTO_PRECHECK_COMMANDS = 2;
const COMMAND_CHECK_TIMEOUT_MS = 3_000;
const NPM_DEFAULT_TEST_PLACEHOLDER_RE = /no test specified/i;
const MAKEFILE_TEST_TARGET_RE = /^test\s*:/m;

const GIT_EVIDENCE_TIMEOUT_MS = 8_000;
const SUBPROCESS_MAX_BUFFER_BYTES = 2 * 1024 * 1024;
const MAX_ARTIFACTS_COUNT = 50;
const MAX_BASELINE_SNAPSHOT_FILES = 2_000;
const MAX_UNTRACKED_LIST_ENTRIES = 20;
const MAX_UNTRACKED_AUTO_PREVIEW_COUNT = 20;
const MAX_UNTRACKED_AUTO_PREVIEW_FILES = 6;
const MAX_PER_FILE_PREVIEW_BYTES = 10 * 1024;
const MAX_SINGLE_FILE_READ_BYTES = 512 * 1024;
const BINARY_SNIFF_BYTES = 8 * 1024;
const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;

const SAFE_ENV_TEMPLATE_BASENAMES = new Set(['.env.example', '.env.sample', '.env.template']);
const SECRET_BASENAMES = new Set([
  'id_rsa',
  'id_ed25519',
  'id_ecdsa',
  'id_dsa',
  '.npmrc',
  '.netrc',
  '.pypirc',
  '.htpasswd',
  'credentials.json',
  'service-account.json',
  'secrets.json',
  'secrets.yaml',
  'secrets.yml',
  'secrets.toml',
  '.secrets',
]);
const SECRET_EXTENSIONS = new Set(['.pem', '.key', '.p12', '.pfx', '.jks', '.keystore', '.kdbx', '.p8']);
const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.bmp',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.tgz',
  '.bz2',
  '.xz',
  '.7z',
  '.wasm',
  '.sqlite',
  '.sqlite3',
  '.db',
  '.node',
  '.so',
  '.dylib',
  '.dll',
  '.exe',
  '.bin',
  '.o',
  '.a',
  '.pyc',
  '.class',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.mp3',
  '.mp4',
  '.mov',
  '.avi',
]);
const NOISY_AUTO_PREVIEW_BASENAMES = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb', 'cargo.lock', 'poetry.lock']);

export type CollectWorkspaceEvidenceOptions = {
  handoffArtifacts?: readonly string[] | null;
  preExistingDirtySnapshot?: ReadonlyMap<string, string> | null;
};

export type StationPreCheckToolRunner = (
  toolName: string,
  args: Record<string, unknown>,
  options: { timeoutMs: number; abortSignal?: AbortSignal },
) => Promise<unknown>;

export type PreviousStationHandoffInput = {
  fromStationName: string;
  instruction: string;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
};

function sliceUtf8Start(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  let bytes = 0;
  let endIndex = 0;
  for (const ch of text) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (bytes + size > maxBytes) break;
    bytes += size;
    endIndex += ch.length;
  }
  return text.slice(0, endIndex);
}

function sliceUtf8End(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  const chars = Array.from(text);
  let bytes = 0;
  let startChar = chars.length;
  for (let index = chars.length - 1; index >= 0; index -= 1) {
    const size = Buffer.byteLength(chars[index], 'utf8');
    if (bytes + size > maxBytes) break;
    bytes += size;
    startChar = index;
  }
  return chars.slice(startChar).join('');
}

export function truncateTextHeadTail(
  text: string,
  maxBytes: number,
  hint = 'use tools or read_past_steps for full content',
): { text: string; truncated: boolean } {
  const totalBytes = Buffer.byteLength(text, 'utf8');
  if (totalBytes <= maxBytes) return { text, truncated: false };
  const markerReserve = 128;
  const usable = Math.max(64, maxBytes - markerReserve);
  const headBytes = Math.floor(usable * 0.48);
  const tailBytes = usable - headBytes;
  const head = sliceUtf8Start(text, headBytes).trimEnd();
  const tail = sliceUtf8End(text, tailBytes).trimStart();
  const omittedBytes = Math.max(1, totalBytes - Buffer.byteLength(head, 'utf8') - Buffer.byteLength(tail, 'utf8'));
  return {
    text: `${head}\n...[truncated ${omittedBytes} bytes — ${hint}]...\n${tail}`,
    truncated: true,
  };
}

function normalizeArtifacts(artifacts: string[] | null | undefined): string[] {
  if (!artifacts?.length) return [];
  const unique = [...new Set(artifacts.map((item) => item.trim()).filter(Boolean))];
  return unique.slice(0, MAX_ARTIFACTS_COUNT);
}

function appendBoundedField(sections: string[], label: string, value: string | null | undefined): void {
  const trimmed = value?.trim();
  if (!trimmed) return;
  const bounded = truncateTextHeadTail(trimmed, HANDOFF_FIELD_MAX_BYTES, 'call read_past_steps for full handoff');
  sections.push(`${label}:\n${bounded.text}`);
}

export function formatPreviousStationHandoff(input: PreviousStationHandoffInput): string {
  const sections: string[] = [`From: ${input.fromStationName.trim() || 'Previous station'}`];
  const instructionText = input.instruction.trim();
  if (instructionText) {
    const bounded = truncateTextHeadTail(instructionText, HANDOFF_FIELD_MAX_BYTES, 'call read_past_steps for full instruction');
    sections.push(`Instruction:\n${bounded.text}`);
  }
  appendBoundedField(sections, 'Observations', input.observations);
  const artifacts = normalizeArtifacts(input.artifacts);
  if (artifacts.length > 0) {
    const artifactBlock = truncateTextHeadTail(
      artifacts.map((item) => `- ${item}`).join('\n'),
      HANDOFF_FIELD_MAX_BYTES,
      'call read_past_steps for full artifact list',
    );
    sections.push(`Artifacts:\n${artifactBlock.text}`);
  }
  appendBoundedField(sections, 'Verification', input.verification);
  return `<previous_station_handoff>\n${sections.join('\n\n')}\n</previous_station_handoff>`;
}

const EVIDENCE_ENVELOPE_RE = /\n*<(workspace_evidence|station_precheck_evidence)>[\s\S]*?<\/\1>\n*/g;

export function stripEvidenceBlocks(input: string): string {
  return input
    .replace(EVIDENCE_ENVELOPE_RE, '\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function appendEvidenceBlocks(baseInput: string, blocks: ReadonlyArray<string | null | undefined>): string {
  const validBlocks = blocks.filter((block): block is string => Boolean(block?.trim()));
  const cleanedBase = validBlocks.length > 0 ? stripEvidenceBlocks(baseInput) : baseInput;
  if (validBlocks.length === 0) return cleanedBase;
  const trimmedBase = cleanedBase.trim();
  return trimmedBase ? [trimmedBase, ...validBlocks].join('\n\n') : validBlocks.join('\n\n');
}

function isExecFileError(error: unknown): error is ExecFileError {
  if (!(error instanceof Error)) return false;
  const candidate = error as Partial<ExecFileError>;
  return typeof candidate.code === 'string' && typeof candidate.stdout === 'string' && typeof candidate.stderr === 'string';
}

function isAbortFailure(error: unknown, abortSignal?: AbortSignal): boolean {
  if (abortSignal?.aborted) return true;
  if (isExecFileError(error) && error.code === ExecFileErrorCode.Abort) return true;
  return error instanceof DOMException && error.name === 'AbortError';
}

async function runGitCommand(cwd: string, args: string[], abortSignal?: AbortSignal): Promise<{ ok: boolean; stdout: string }> {
  try {
    const result = await ExecHelper.execFile('git', args, {
      cwd,
      timeout: GIT_EVIDENCE_TIMEOUT_MS,
      maxBuffer: SUBPROCESS_MAX_BUFFER_BYTES,
      abortSignal,
    });
    return { ok: result.exitCode === 0, stdout: result.stdout };
  } catch (error) {
    if (isAbortFailure(error, abortSignal)) throw error;
    if (isExecFileError(error) && error.code === ExecFileErrorCode.MaxBuffer && error.stdout) {
      return { ok: true, stdout: error.stdout };
    }
    return { ok: false, stdout: '' };
  }
}

async function runGitDiffWithHeadFallback(cwd: string, baseArgs: string[], abortSignal?: AbortSignal, paths?: readonly string[]): Promise<string> {
  const pathArgs = paths?.length ? ['--', ...paths] : [];
  const withHead = await runGitCommand(cwd, [...baseArgs, 'HEAD', ...pathArgs], abortSignal);
  if (withHead.ok) return withHead.stdout.trim();
  const withoutHead = await runGitCommand(cwd, [...baseArgs, ...pathArgs], abortSignal);
  return withoutHead.ok ? withoutHead.stdout.trim() : '';
}

function isSensitiveEnvBasename(lowerName: string): boolean {
  if (SAFE_ENV_TEMPLATE_BASENAMES.has(lowerName)) return false;
  return lowerName === '.env' || lowerName.startsWith('.env.') || lowerName.endsWith('.env');
}

function isSecretEvidencePath(relPath: string): boolean {
  const normalized = relPath.replaceAll('\\', '/');
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) return true;
  if (segments.some((segment) => segment === '.git')) return true;
  const lowerBase = segments[segments.length - 1].toLowerCase();
  if (isSensitiveEnvBasename(lowerBase) || SECRET_BASENAMES.has(lowerBase)) return true;
  return SECRET_EXTENSIONS.has(extname(lowerBase));
}

function isBinaryEvidenceExtension(relPath: string): boolean {
  return BINARY_EXTENSIONS.has(extname(relPath).toLowerCase());
}

function isAutoPreviewEligiblePath(relPath: string): boolean {
  if (isSecretEvidencePath(relPath) || isBinaryEvidenceExtension(relPath)) return false;
  const lower = relPath.replaceAll('\\', '/').toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (NOISY_AUTO_PREVIEW_BASENAMES.has(base)) return false;
  return !base.endsWith('.min.js') && !base.endsWith('.min.css') && !base.endsWith('.map') && !base.endsWith('.lock');
}

function normalizeArtifactRelativePath(realRoot: string, rawArtifact: string): string | null {
  const trimmed = rawArtifact.trim();
  if (!trimmed || trimmed.includes('\0') || URL_SCHEME_RE.test(trimmed)) return null;
  const candidate = isAbsolute(trimmed) ? resolve(trimmed) : resolve(realRoot, trimmed);
  const rel = relative(realRoot, candidate);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  return rel.replaceAll('\\', '/');
}

function collectSafeArtifactPaths(realRoot: string, artifacts: readonly string[] | null | undefined): string[] {
  if (!artifacts?.length) return [];
  const unique = new Set<string>();
  for (const raw of artifacts) {
    const rel = normalizeArtifactRelativePath(realRoot, raw);
    if (rel && !isSecretEvidencePath(rel)) unique.add(rel);
    if (unique.size >= MAX_ARTIFACTS_COUNT) break;
  }
  return [...unique];
}

function parseUntrackedFilesOutput(stdout: string): string[] {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function formatUntrackedFilesSection(untrackedFiles: readonly string[]): string | null {
  if (untrackedFiles.length === 0) return null;
  const listed = untrackedFiles.slice(0, MAX_UNTRACKED_LIST_ENTRIES).map((item) => `- ${item}`);
  const remaining = untrackedFiles.length - listed.length;
  if (remaining > 0) listed.push(`- ... (+${remaining} more untracked files)`);
  const bounded = truncateTextHeadTail(listed.join('\n'), WORKSPACE_SUMMARY_MAX_BYTES, 'run git status --short for full untracked list');
  return `Untracked files:\n${bounded.text}`;
}

async function resolveSafeFileOnDisk(realRoot: string, relPath: string): Promise<string | null> {
  if (isSecretEvidencePath(relPath) || isBinaryEvidenceExtension(relPath)) return null;
  const absPath = resolve(realRoot, relPath);
  const resolvedReal = await realpath(absPath).catch(() => null);
  if (!resolvedReal) return null;
  const safeRel = relative(realRoot, resolvedReal);
  if (!safeRel || safeRel.startsWith('..') || isAbsolute(safeRel)) return null;
  const info = await stat(resolvedReal).catch(() => null);
  if (!info?.isFile() || info.size > MAX_SINGLE_FILE_READ_BYTES) return null;
  return resolvedReal;
}

async function readBoundedUntrackedFilePreview(realRoot: string, relPath: string, maxBytes: number): Promise<string | null> {
  const safePath = await resolveSafeFileOnDisk(realRoot, relPath);
  if (!safePath) return null;
  const buffer = await readFile(safePath).catch(() => null);
  if (!buffer || buffer.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return null;
  const text = buffer.toString('utf8').trim();
  if (!text) return `--- ${relPath} ---\n(empty file)`;
  const bounded = truncateTextHeadTail(text, maxBytes, `read ${relPath} directly for full content`);
  return `--- ${relPath} ---\n${bounded.text}`;
}

async function buildUntrackedPreviewsSection(realRoot: string, paths: readonly string[], totalBudgetBytes: number, header: string): Promise<string | null> {
  if (paths.length === 0 || totalBudgetBytes < 256) return null;
  const entries: string[] = [];
  let remaining = totalBudgetBytes;
  for (let index = 0; index < paths.length; index += 1) {
    if (remaining < 256) break;
    const perFileBudget = Math.min(MAX_PER_FILE_PREVIEW_BYTES, Math.max(256, Math.floor(remaining / (paths.length - index))));
    const preview = await readBoundedUntrackedFilePreview(realRoot, paths[index], perFileBudget);
    if (!preview) continue;
    const entryBytes = Buffer.byteLength(preview, 'utf8') + 2;
    if (entryBytes > remaining && entries.length > 0) break;
    entries.push(preview);
    remaining -= entryBytes;
  }
  return entries.length > 0 ? `${header}:\n${entries.join('\n\n')}` : null;
}

async function buildHandoffPrioritySections(params: {
  cwd: string;
  realRoot: string;
  safeArtifacts: readonly string[];
  untrackedSet: ReadonlySet<string>;
  diffRaw: string;
  abortSignal?: AbortSignal;
}): Promise<string[]> {
  const { cwd, realRoot, safeArtifacts, untrackedSet, diffRaw, abortSignal } = params;
  const untrackedArtifacts = safeArtifacts.filter((item) => untrackedSet.has(item));
  const trackedArtifacts = safeArtifacts.filter((item) => !untrackedSet.has(item));

  const [artifactDiffRaw, untrackedSection] = await Promise.all([
    trackedArtifacts.length > 0 ? runGitDiffWithHeadFallback(cwd, ['diff'], abortSignal, trackedArtifacts) : Promise.resolve(''),
    buildUntrackedPreviewsSection(realRoot, untrackedArtifacts, WORKSPACE_ARTIFACT_PREVIEW_MAX_BYTES, 'Handoff untracked files'),
  ]);

  const sections: string[] = [];
  let usedArtifactDiffBytes = 0;
  if (artifactDiffRaw) {
    const bounded = truncateTextHeadTail(artifactDiffRaw, WORKSPACE_DIFF_MAX_BYTES, 'run git diff on specific files for full patch').text;
    usedArtifactDiffBytes = Buffer.byteLength(bounded, 'utf8');
    sections.push(`Handoff artifact diff:\n${bounded}`);
  }
  if (untrackedSection) sections.push(untrackedSection);
  if (diffRaw && diffRaw !== artifactDiffRaw) {
    const remainingDiffBudget = Math.max(2 * 1024, WORKSPACE_DIFF_MAX_BYTES - usedArtifactDiffBytes);
    sections.push(`Diff:\n${truncateTextHeadTail(diffRaw, remainingDiffBudget, 'run git diff on specific files for full patch').text}`);
  }
  return sections;
}

async function buildDefaultWorkspaceDiffSections(params: { realRoot: string; untrackedFiles: readonly string[]; diffRaw: string }): Promise<string[]> {
  const { realRoot, untrackedFiles, diffRaw } = params;
  const previewTargets =
    untrackedFiles.length > 0 && untrackedFiles.length <= MAX_UNTRACKED_AUTO_PREVIEW_COUNT
      ? untrackedFiles.filter(isAutoPreviewEligiblePath).slice(0, MAX_UNTRACKED_AUTO_PREVIEW_FILES)
      : [];

  const sections: string[] = [];
  let usedDiffBytes = 0;
  if (diffRaw) {
    const diffBudget = previewTargets.length > 0 ? Math.min(WORKSPACE_DIFF_MAX_BYTES, 6 * 1024) : WORKSPACE_DIFF_MAX_BYTES;
    const boundedDiff = truncateTextHeadTail(diffRaw, diffBudget, 'run git diff on specific files for full patch').text;
    usedDiffBytes = Buffer.byteLength(boundedDiff, 'utf8');
    sections.push(`Diff:\n${boundedDiff}`);
  }

  if (previewTargets.length > 0) {
    const previewBudget = diffRaw
      ? Math.min(WORKSPACE_ARTIFACT_PREVIEW_MAX_BYTES, Math.max(3 * 1024, WORKSPACE_DIFF_MAX_BYTES - usedDiffBytes))
      : WORKSPACE_ARTIFACT_PREVIEW_MAX_BYTES;
    const untrackedPreviews = await buildUntrackedPreviewsSection(realRoot, previewTargets, previewBudget, 'Untracked file previews');
    if (untrackedPreviews) sections.push(untrackedPreviews);
  }
  return sections;
}

function parseNullDelimitedPaths(stdout: string): string[] {
  return stdout
    .split('\0')
    .map((entry) => entry.trim().replaceAll('\\', '/'))
    .filter(Boolean);
}

async function hashWorkspaceFile(cwd: string, relPath: string): Promise<string> {
  const absPath = resolve(cwd, relPath);
  const info = await stat(absPath).catch(() => null);
  if (!info) return '<deleted>';
  if (!info.isFile()) return '<nonfile>';
  if (info.size > MAX_SINGLE_FILE_READ_BYTES) return '<large>';
  const buffer = await readFile(absPath).catch(() => null);
  if (!buffer) return '<deleted>';
  return createHash('sha256').update(buffer).digest('hex');
}

async function listWorkspaceDirtyPaths(cwd: string, abortSignal?: AbortSignal): Promise<string[]> {
  const [unstaged, staged, untracked] = await Promise.all([
    runGitCommand(cwd, ['diff', '--name-only', '-z', '--relative', '--no-renames'], abortSignal),
    runGitCommand(cwd, ['diff', '--cached', '--name-only', '-z', '--relative', '--no-renames'], abortSignal),
    runGitCommand(cwd, ['ls-files', '--others', '--exclude-standard', '-z'], abortSignal),
  ]);
  const tracked = new Set<string>();
  for (const result of [unstaged, staged]) {
    if (!result.ok) continue;
    for (const relPath of parseNullDelimitedPaths(result.stdout)) tracked.add(relPath);
  }
  const untrackedOnly = new Set<string>();
  if (untracked.ok) {
    for (const relPath of parseNullDelimitedPaths(untracked.stdout)) {
      if (!tracked.has(relPath)) untrackedOnly.add(relPath);
    }
  }
  return [...[...tracked].sort((left, right) => left.localeCompare(right)), ...[...untrackedOnly].sort((left, right) => left.localeCompare(right))];
}

export async function captureWorkspaceDirtySnapshot(workspaceRoot: string | null | undefined, abortSignal?: AbortSignal): Promise<ReadonlyMap<string, string>> {
  const cwd = workspaceRoot?.trim();
  if (!cwd) return new Map();

  const inside = await runGitCommand(cwd, ['rev-parse', '--is-inside-work-tree'], abortSignal);
  if (!inside.ok || inside.stdout.trim() !== 'true') return new Map();

  const dirtyPaths = (await listWorkspaceDirtyPaths(cwd, abortSignal)).slice(0, MAX_BASELINE_SNAPSHOT_FILES);
  const entries = await Promise.all(dirtyPaths.map(async (relPath) => [relPath, await hashWorkspaceFile(cwd, relPath)] as const));
  return new Map(entries);
}

async function findUntouchedPreExistingPaths(cwd: string, baseline?: ReadonlyMap<string, string> | null): Promise<string[]> {
  if (!baseline?.size) return [];
  const entries = [...baseline.entries()];
  const checks = await Promise.all(
    entries.map(async ([relPath, baselineHash]) => {
      const currentHash = await hashWorkspaceFile(cwd, relPath);
      return currentHash === baselineHash ? relPath : null;
    }),
  );
  return checks.filter((item): item is string => item !== null).sort((left, right) => left.localeCompare(right));
}

function extractStatusLinePath(line: string): string {
  const raw = line.slice(3).trim();
  const target = raw.includes(' -> ') ? raw.slice(raw.lastIndexOf(' -> ') + 4).trim() : raw;
  const unquoted = target.startsWith('"') && target.endsWith('"') ? target.slice(1, -1) : target;
  return unquoted.replaceAll('\\', '/');
}

function filterGitStatusOutput(stdout: string, untouchedSet: ReadonlySet<string>): string {
  if (untouchedSet.size === 0) return stdout.trim();
  const lines = stdout
    .replace(/\r?\n$/, '')
    .split(/\r?\n/)
    .filter((line) => line.length > 0 && !untouchedSet.has(extractStatusLinePath(line)));
  return lines.join('\n').trim();
}

function buildDiffExcludePathspecs(untouchedPreExisting: readonly string[]): string[] | undefined {
  if (untouchedPreExisting.length === 0) return undefined;
  return ['.', ...untouchedPreExisting.map((item) => `:(exclude,literal)${item}`)];
}

function formatPreExistingDirtySection(untouchedPreExisting: readonly string[]): string | null {
  if (untouchedPreExisting.length === 0) return null;
  const listed = untouchedPreExisting.map((item) => `- ${item}`).join('\n');
  const bounded = truncateTextHeadTail(listed, WORKSPACE_SUMMARY_MAX_BYTES, 'run git status --short for full pre-existing list');
  return `Pre-existing uncommitted files present BEFORE this task started (untouched during this task — DO NOT flag as out-of-scope or ask to revert):\n${bounded.text}`;
}

function buildWorkspaceSummarySections(input: {
  untouchedPreExisting: readonly string[];
  statusText: string;
  untrackedFiles: readonly string[];
  diffStatRaw: string;
}): string[] {
  const sections: string[] = [];
  const preExistingSection = formatPreExistingDirtySection(input.untouchedPreExisting);
  if (preExistingSection) sections.push(preExistingSection);
  if (input.statusText) {
    sections.push(`Git status:\n${truncateTextHeadTail(input.statusText, WORKSPACE_SUMMARY_MAX_BYTES, 'run git status for full output').text}`);
  }
  const untrackedListSection = formatUntrackedFilesSection(input.untrackedFiles);
  if (untrackedListSection) sections.push(untrackedListSection);
  if (input.diffStatRaw) {
    sections.push(`Diff stat:\n${truncateTextHeadTail(input.diffStatRaw, WORKSPACE_SUMMARY_MAX_BYTES, 'run git diff --stat for full summary').text}`);
  }
  return sections;
}

export async function collectWorkspaceEvidence(
  workspaceRoot: string | null | undefined,
  abortSignal?: AbortSignal,
  options?: CollectWorkspaceEvidenceOptions,
): Promise<string | null> {
  const cwd = workspaceRoot?.trim();
  if (!cwd) return null;

  const inside = await runGitCommand(cwd, ['rev-parse', '--is-inside-work-tree'], abortSignal);
  if (!inside.ok || inside.stdout.trim() !== 'true') return null;

  const hasBaseline = Boolean(options?.preExistingDirtySnapshot?.size);
  const statusArgs = hasBaseline ? ['-c', 'core.quotePath=false', 'status', '--short', '--untracked-files=all'] : ['status', '--short'];
  const [statusResult, untrackedResult, untouchedPreExisting] = await Promise.all([
    runGitCommand(cwd, statusArgs, abortSignal),
    runGitCommand(cwd, ['-c', 'core.quotePath=false', 'ls-files', '--others', '--exclude-standard'], abortSignal),
    findUntouchedPreExistingPaths(cwd, options?.preExistingDirtySnapshot),
  ]);

  const untouchedSet = new Set(untouchedPreExisting);
  const statusText = statusResult.ok ? filterGitStatusOutput(statusResult.stdout, untouchedSet) : '';
  const allUntracked = untrackedResult.ok ? parseUntrackedFilesOutput(untrackedResult.stdout) : [];
  const untrackedFiles = untouchedSet.size > 0 ? allUntracked.filter((item) => !untouchedSet.has(item.replaceAll('\\', '/'))) : allUntracked;
  if (!statusText && untrackedFiles.length === 0 && untouchedPreExisting.length === 0) return null;

  const diffPathspecs = buildDiffExcludePathspecs(untouchedPreExisting);
  const [diffStatRaw, diffRaw, realRoot] = await Promise.all([
    runGitDiffWithHeadFallback(cwd, ['diff', '--stat'], abortSignal, diffPathspecs),
    runGitDiffWithHeadFallback(cwd, ['diff'], abortSignal, diffPathspecs),
    realpath(cwd).catch(() => resolve(cwd)),
  ]);

  const sections = buildWorkspaceSummarySections({ untouchedPreExisting, statusText, untrackedFiles, diffStatRaw });
  const safeArtifacts = collectSafeArtifactPaths(realRoot, options?.handoffArtifacts).filter((item) => !untouchedSet.has(item));
  const detailSections =
    safeArtifacts.length > 0
      ? await buildHandoffPrioritySections({ cwd, realRoot, safeArtifacts, untrackedSet: new Set(untrackedFiles), diffRaw, abortSignal })
      : await buildDefaultWorkspaceDiffSections({ realRoot, untrackedFiles, diffRaw });
  sections.push(...detailSections);

  return `<workspace_evidence>\n${sections.join('\n\n')}\n</workspace_evidence>`;
}

function clampPreCheckTimeout(timeoutMs: number | undefined): number {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs)) return DEFAULT_PRECHECK_TIMEOUT_MS;
  return Math.max(MIN_PRECHECK_TIMEOUT_MS, Math.min(MAX_PRECHECK_TIMEOUT_MS, Math.floor(timeoutMs)));
}

function combineCommandOutput(stdout: string | undefined, stderr: string | undefined): string {
  const out = stdout?.trim() ?? '';
  const err = stderr?.trim() ?? '';
  if (out && err && out !== err) return `${out}\n${err}`;
  return out || err;
}

function resolveShellInvocation(command: string): { file: string; args: string[] } {
  if (process.platform === 'win32') {
    return { file: process.env.ComSpec ?? 'cmd.exe', args: ['/c', command] };
  }
  return { file: '/bin/sh', args: ['-c', command] };
}

export type DetectAutoPreCheckOptions = {
  hasCommand?: (cmd: string) => Promise<boolean>;
};

type PackageJsonSummary = {
  packageManager: string;
  scripts: Record<string, unknown>;
};

type ShellCommandExecutionResult = {
  command: string;
  exitCode: number | null;
  timedOut: boolean;
  rawOutput: string;
};

async function fileExists(targetPath: string): Promise<boolean> {
  const info = await stat(targetPath).catch(() => null);
  return Boolean(info?.isFile());
}

async function readSmallUtf8File(targetPath: string): Promise<string | null> {
  const info = await stat(targetPath).catch(() => null);
  if (!info?.isFile() || info.size > MAX_SINGLE_FILE_READ_BYTES) return null;
  return readFile(targetPath, 'utf8').catch(() => null);
}

async function hasShellCommand(command: string): Promise<boolean> {
  const invocation =
    process.platform === 'win32' ? { file: 'where', args: [command] } : { file: '/bin/sh', args: ['-c', 'command -v "$1" >/dev/null 2>&1', '_', command] };
  try {
    const result = await ExecHelper.execFile(invocation.file, invocation.args, { timeout: COMMAND_CHECK_TIMEOUT_MS });
    return result.exitCode === 0;
  } catch {
    return false;
  }
}

function asPlainObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    return asPlainObject(JSON.parse(raw));
  } catch {
    return null;
  }
}

async function readPackageJsonSummary(workspaceRoot: string): Promise<PackageJsonSummary | null> {
  const raw = await readSmallUtf8File(resolve(workspaceRoot, 'package.json'));
  const record = raw ? parseJsonObject(raw) : null;
  if (!record) return null;
  const scripts = asPlainObject(record.scripts) ?? {};
  const packageManager = typeof record.packageManager === 'string' ? record.packageManager.trim() : '';
  return { packageManager, scripts };
}

async function resolveNodeRunner(workspaceRoot: string, packageManager: string): Promise<'bun' | 'npm'> {
  if (packageManager.startsWith('bun@')) return 'bun';
  const [hasBunLock, hasBunLockb] = await Promise.all([fileExists(resolve(workspaceRoot, 'bun.lock')), fileExists(resolve(workspaceRoot, 'bun.lockb'))]);
  return hasBunLock || hasBunLockb ? 'bun' : 'npm';
}

async function detectNodeTypecheckCommand(workspaceRoot: string, runner: 'bun' | 'npm', scripts: Record<string, unknown>): Promise<string | null> {
  const typecheckScript = typeof scripts.typecheck === 'string' ? scripts.typecheck.trim() : '';
  if (typecheckScript) return `${runner} run typecheck`;
  const [hasTsconfig, hasLocalTsc] = await Promise.all([
    fileExists(resolve(workspaceRoot, 'tsconfig.json')),
    fileExists(resolve(workspaceRoot, 'node_modules/.bin/tsc')),
  ]);
  return hasTsconfig && hasLocalTsc ? './node_modules/.bin/tsc --noEmit' : null;
}

function detectNodeTestCommand(runner: 'bun' | 'npm', scripts: Record<string, unknown>): string | null {
  const testScript = typeof scripts.test === 'string' ? scripts.test.trim() : '';
  if (!testScript || NPM_DEFAULT_TEST_PLACEHOLDER_RE.test(testScript)) return null;
  return runner === 'bun' ? 'bun run test' : 'npm test';
}

async function detectNodePreCheckCommands(workspaceRoot: string): Promise<string[]> {
  const pkg = await readPackageJsonSummary(workspaceRoot);
  if (!pkg) return [];
  const runner = await resolveNodeRunner(workspaceRoot, pkg.packageManager);
  const typecheckCmd = await detectNodeTypecheckCommand(workspaceRoot, runner, pkg.scripts);
  const testCmd = detectNodeTestCommand(runner, pkg.scripts);
  return [typecheckCmd, testCmd].filter((cmd): cmd is string => Boolean(cmd));
}

async function detectPythonPreCheckCommand(workspaceRoot: string, hasCommand: (cmd: string) => Promise<boolean>): Promise<string | null> {
  const markers = await Promise.all([
    fileExists(resolve(workspaceRoot, 'pyproject.toml')),
    fileExists(resolve(workspaceRoot, 'pytest.ini')),
    fileExists(resolve(workspaceRoot, 'setup.cfg')),
  ]);
  if (!markers.some(Boolean)) return null;
  return (await hasCommand('pytest')) ? 'pytest -q' : null;
}

async function detectMakefileTestCommand(workspaceRoot: string): Promise<string | null> {
  const makefile = await readSmallUtf8File(resolve(workspaceRoot, 'Makefile'));
  if (!makefile) return null;
  return MAKEFILE_TEST_TARGET_RE.test(makefile) ? 'make test' : null;
}

function appendUniqueCommands(target: string[], candidates: ReadonlyArray<string | null | undefined>): void {
  for (const candidate of candidates) {
    if (!candidate || target.includes(candidate)) continue;
    target.push(candidate);
    if (target.length >= MAX_AUTO_PRECHECK_COMMANDS) return;
  }
}

export async function detectAutoPreCheckCommands(workspaceRoot: string, options?: DetectAutoPreCheckOptions): Promise<string[]> {
  const cwd = workspaceRoot.trim();
  if (!cwd) return [];

  const commands: string[] = [];
  appendUniqueCommands(commands, await detectNodePreCheckCommands(cwd));
  if (commands.length >= MAX_AUTO_PRECHECK_COMMANDS) return commands;

  const hasCommand = options?.hasCommand ?? hasShellCommand;
  const [pythonCmd, hasCargo, hasGoMod] = await Promise.all([
    detectPythonPreCheckCommand(cwd, hasCommand),
    fileExists(resolve(cwd, 'Cargo.toml')),
    fileExists(resolve(cwd, 'go.mod')),
  ]);

  appendUniqueCommands(commands, [pythonCmd, hasCargo ? 'cargo test --no-fail-fast' : null, hasGoMod ? 'go test ./...' : null]);

  if (commands.length === 0) {
    appendUniqueCommands(commands, [await detectMakefileTestCommand(cwd)]);
  }
  return commands;
}

function formatShellExitCode(result: ShellCommandExecutionResult): string | number {
  if (result.exitCode !== null) return result.exitCode;
  return result.timedOut ? 'timeout' : 'error';
}

async function execShellPreCheckCommand(command: string, cwd: string, timeoutMs: number, abortSignal?: AbortSignal): Promise<ShellCommandExecutionResult> {
  const shell = resolveShellInvocation(command);
  let exitCode: number | null = null;
  let timedOut = false;
  let rawOutput = '';

  try {
    const result = await ExecHelper.execFile(shell.file, shell.args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: SUBPROCESS_MAX_BUFFER_BYTES,
      abortSignal,
    });
    exitCode = result.exitCode;
    rawOutput = combineCommandOutput(result.stdout, result.stderr);
  } catch (error) {
    if (isAbortFailure(error, abortSignal)) throw error;
    if (isExecFileError(error)) {
      timedOut = error.code === ExecFileErrorCode.Timeout;
      rawOutput = combineCommandOutput(error.stdout, error.stderr) || error.message;
    } else {
      rawOutput = error instanceof Error ? error.message : String(error);
    }
  }

  return { command, exitCode, timedOut, rawOutput };
}

async function runShellPreCheck(command: string, cwd: string, timeoutMs: number, abortSignal?: AbortSignal): Promise<string> {
  const result = await execShellPreCheckCommand(command, cwd, timeoutMs, abortSignal);
  const bounded = result.rawOutput
    ? truncateTextHeadTail(result.rawOutput, PRECHECK_OUTPUT_MAX_BYTES, 're-run command selectively for full output').text
    : '(no output)';
  return [
    '<station_precheck_evidence>',
    `Command: ${result.command}`,
    `Exit code: ${formatShellExitCode(result)}`,
    `Timed out: ${result.timedOut}`,
    'Output:',
    bounded,
    '</station_precheck_evidence>',
  ].join('\n');
}

function formatAutoPreCheckEntry(result: ShellCommandExecutionResult, outputBudgetBytes: number): string {
  const bounded = result.rawOutput
    ? truncateTextHeadTail(result.rawOutput, outputBudgetBytes, 're-run command selectively for full output').text
    : '(no output)';
  return [`Command: ${result.command}`, `Exit code: ${formatShellExitCode(result)}`, `Timed out: ${result.timedOut}`, 'Output:', bounded].join('\n');
}

function formatAutoPreCheckEvidence(results: readonly ShellCommandExecutionResult[]): string {
  let remainingBudget = Math.max(512, PRECHECK_OUTPUT_MAX_BYTES - 256 * results.length);
  const sections: string[] = [];
  for (let index = 0; index < results.length; index += 1) {
    const remainingCount = results.length - index;
    const entryBudget = Math.max(256, Math.floor(remainingBudget / remainingCount));
    const entry = formatAutoPreCheckEntry(results[index], entryBudget);
    sections.push(entry);
    remainingBudget = Math.max(0, remainingBudget - Buffer.byteLength(entry, 'utf8'));
  }
  const body = truncateTextHeadTail(['Mode: auto', ...sections].join('\n\n'), PRECHECK_OUTPUT_MAX_BYTES, 're-run commands selectively for full output').text;
  return `<station_precheck_evidence>\n${body}\n</station_precheck_evidence>`;
}

export async function runAutoPreCheck(cwd: string, timeoutMs: number, abortSignal?: AbortSignal): Promise<string | null> {
  const commands = await detectAutoPreCheckCommands(cwd);
  if (commands.length === 0) return null;

  const deadline = Date.now() + timeoutMs;
  const results: ShellCommandExecutionResult[] = [];
  for (const command of commands) {
    if (abortSignal?.aborted) break;
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;
    const result = await execShellPreCheckCommand(command, cwd, remainingMs, abortSignal);
    results.push(result);
    if (result.timedOut) break;
  }

  if (results.length === 0) return null;
  return formatAutoPreCheckEvidence(results);
}

function serializeToolOutput(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value === undefined || value === null) return '';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

async function runToolPreCheck(
  toolName: string,
  args: Record<string, unknown>,
  timeoutMs: number,
  toolRunner: StationPreCheckToolRunner,
  abortSignal?: AbortSignal,
): Promise<string> {
  const controller = new AbortController();
  let timedOut = false;
  const onParentAbort = () => controller.abort();
  abortSignal?.addEventListener('abort', onParentAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let status = 'ok';
  let rawOutput = '';
  try {
    const result = await toolRunner(toolName, args, { timeoutMs, abortSignal: controller.signal });
    rawOutput = serializeToolOutput(result);
  } catch (error) {
    if (abortSignal?.aborted) throw error;
    status = timedOut ? 'timeout' : 'error';
    rawOutput = error instanceof Error ? error.message : String(error);
  } finally {
    clearTimeout(timer);
    abortSignal?.removeEventListener('abort', onParentAbort);
  }

  const bounded = rawOutput ? truncateTextHeadTail(rawOutput, PRECHECK_OUTPUT_MAX_BYTES, 'call the tool directly for full output').text : '(no output)';
  return [
    '<station_precheck_evidence>',
    `Tool: ${toolName}`,
    `Status: ${status}`,
    `Timed out: ${timedOut}`,
    'Output:',
    bounded,
    '</station_precheck_evidence>',
  ].join('\n');
}

export function executeStationPreCheck(input: {
  preCheck?: StepPreCheckConfig | null;
  workspaceRoot?: string | null;
  abortSignal?: AbortSignal;
  toolRunner?: StationPreCheckToolRunner;
}): Promise<string | null> {
  const preCheck = input.preCheck;
  if (!preCheck) return Promise.resolve(null);

  const command = preCheck.command?.trim();
  if (command) {
    const cwd = input.workspaceRoot?.trim();
    if (!cwd) return Promise.resolve(null);
    return runShellPreCheck(command, cwd, clampPreCheckTimeout(preCheck.timeoutMs), input.abortSignal);
  }

  const toolName = preCheck.toolName?.trim();
  if (toolName) {
    if (!input.toolRunner) return Promise.resolve(null);
    return runToolPreCheck(toolName, preCheck.args ?? {}, clampPreCheckTimeout(preCheck.timeoutMs), input.toolRunner, input.abortSignal);
  }

  if (preCheck.mode === 'auto') {
    const cwd = input.workspaceRoot?.trim();
    if (!cwd) return Promise.resolve(null);
    const autoTimeoutMs = clampPreCheckTimeout(preCheck.timeoutMs ?? DEFAULT_AUTO_PRECHECK_TIMEOUT_MS);
    return runAutoPreCheck(cwd, autoTimeoutMs, input.abortSignal);
  }

  return Promise.resolve(null);
}
