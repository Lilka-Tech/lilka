import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import type { LiveQuotaProbeSnapshot, QuotaProbeContext, QuotaWindowSnapshot } from '../../../domain/contracts/usage-quota-probe.port';
import { asRecord, firstDefined, firstNonEmptyString, readNonEmptyString } from '../external-collectors/collector-file-utils';

const execFileAsync = promisify(execFile);
const AGY_TIMEOUT_MS = 12_000;
const AGY_MAX_BUFFER = 1024 * 1024;
const PERCENT_PATTERN = /^(\d+(?:\.\d+)?)%$/;
const SAFE_ERROR_CODE_PATTERN = /^[A-Z0-9_]{1,48}$/;

const ALLOWED_CHILD_ENV_KEYS = [
  'PATH',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TMPDIR',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_CACHE_HOME',
  'XDG_STATE_HOME',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'NODE_EXTRA_CA_CERTS',
] as const;

export type ExecCommandFn = (
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number; env: NodeJS.ProcessEnv },
) => Promise<{ stdout: string; stderr?: string }>;

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function parseJsonQuotaItem(groupName: string, rawQuota: unknown): QuotaWindowSnapshot | null {
  const q = asRecord(rawQuota);
  if (!q) return null;
  const rem = Number(firstDefined(q.remaining_percentage, q.remainingPercent, q.remaining));
  if (!Number.isFinite(rem)) return null;

  const clampedRem = clampPercent(rem);
  const label = firstNonEmptyString(q.label, q.window, q.name) ?? 'Quota';
  const resetsAt = firstNonEmptyString(q.reset_time, q.resets_at, q.resetsAt);

  return {
    group: groupName,
    label: `${groupName} · ${label}`,
    shortLabel: label,
    usedPercent: Math.round((100 - clampedRem) * 10) / 10,
    remainingPercent: Math.round(clampedRem * 10) / 10,
    resetsAt,
  };
}

function parseJsonGroups(groups: unknown[]): QuotaWindowSnapshot[] {
  const windows: QuotaWindowSnapshot[] = [];

  for (const item of groups) {
    const group = asRecord(item);
    if (!group) continue;
    const groupName = readNonEmptyString(group.name) ?? 'Antigravity';
    const quotas = Array.isArray(group.quotas) ? group.quotas : [];

    for (const rawQuota of quotas) {
      const parsed = parseJsonQuotaItem(groupName, rawQuota);
      if (parsed) windows.push(parsed);
    }
  }

  return windows;
}

function parseTsvLine(line: string): QuotaWindowSnapshot | null {
  const parts = line.split('\t').map((segment) => segment.trim());
  if (parts.length < 3) return null;
  const [groupName, label, pctStr, resetStr] = parts;
  if (!groupName || !label || !pctStr) return null;

  const match = pctStr.match(PERCENT_PATTERN);
  if (!match?.[1]) return null;

  const rem = clampPercent(Number(match[1]));
  const shortLabel = label.replace(/\s*Limit Remaining$/i, '').trim() || label;

  return {
    group: groupName,
    label: `${groupName} · ${shortLabel}`,
    shortLabel,
    usedPercent: Math.round((100 - rem) * 10) / 10,
    remainingPercent: Math.round(rem * 10) / 10,
    resetsAt: resetStr || null,
  };
}

function parseTsvResponse(text: string): QuotaWindowSnapshot[] {
  const windows: QuotaWindowSnapshot[] = [];
  for (const line of text.split('\n')) {
    const parsed = parseTsvLine(line);
    if (parsed) windows.push(parsed);
  }
  return windows;
}

export function parseAntigravityQuotaOutput(raw: unknown): { planLabel: string; windows: QuotaWindowSnapshot[] } {
  let parsedObj: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    try {
      parsedObj = asRecord(JSON.parse(raw));
    } catch {
      const tsvWindows = parseTsvResponse(raw);
      if (tsvWindows.length > 0) {
        return { planLabel: 'Antigravity', windows: tsvWindows };
      }
      throw new Error('INVALID_AGY_OUTPUT');
    }
  } else {
    parsedObj = asRecord(raw);
  }

  if (!parsedObj) {
    return { planLabel: 'Antigravity', windows: [] };
  }

  const command = asRecord(parsedObj.command);
  const data = asRecord(command?.data);
  const rawGroups = Array.isArray(data?.groups) ? data.groups : [];
  let windows = parseJsonGroups(rawGroups);

  if (windows.length === 0 && typeof parsedObj.response === 'string') {
    windows = parseTsvResponse(parsedObj.response);
  }

  const planLabel = readNonEmptyString(data?.plan_name) ?? readNonEmptyString(parsedObj.plan) ?? 'Antigravity';
  return { planLabel, windows };
}

function buildAgyChildEnv(homeDir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  env.HOME = homeDir;
  for (const key of ALLOWED_CHILD_ENV_KEYS) {
    const value = process.env[key];
    if (typeof value === 'string' && value.length > 0) {
      env[key] = value;
    }
  }
  return env;
}

async function isExecutableFile(candidate: string): Promise<boolean> {
  try {
    const fileStat = await stat(candidate);
    if (!fileStat.isFile()) return false;
    if (process.platform !== 'win32') {
      await access(candidate, constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

export async function resolveAgyBinary(homeDir: string, pathEnv = process.env.PATH ?? ''): Promise<string | null> {
  const localBin = join(homeDir, '.local', 'bin', 'agy');
  if (await isExecutableFile(localBin)) return localBin;

  for (const dir of pathEnv.split(delimiter)) {
    const trimmed = dir.trim();
    if (!trimmed || !isAbsolute(trimmed)) continue;
    const candidate = join(trimmed, 'agy');
    if (await isExecutableFile(candidate)) return candidate;
  }

  return null;
}

function formatAgyExitMetadata(rec: Record<string, unknown>): string {
  const signal = readNonEmptyString(rec.signal);
  if (signal && SAFE_ERROR_CODE_PATTERN.test(signal)) return `agy usage terminated by signal ${signal}`;
  const code = rec.code;
  if (typeof code === 'number' && Number.isFinite(code)) return `agy usage exited with code ${code}`;
  if (typeof code === 'string' && SAFE_ERROR_CODE_PATTERN.test(code)) return `agy usage failed (${code})`;
  return 'Failed to query agy usage';
}

function mapAgyExecErrorDetail(error: unknown): string {
  if (error instanceof Error && error.message === 'INVALID_AGY_OUTPUT') {
    return 'Invalid agy usage output';
  }
  const rec = asRecord(error);
  if (!rec) return 'Failed to query agy usage';
  if (rec.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'agy usage output exceeded buffer limit';
  if (rec.killed === true || rec.code === 'ETIMEDOUT') return 'agy usage command timed out';
  return formatAgyExitMetadata(rec);
}

export type ProbeAntigravityQuotaOptions = {
  execCommand?: ExecCommandFn;
  pathEnv?: string;
};

export async function probeAntigravityQuota(context: QuotaProbeContext, options: ProbeAntigravityQuotaOptions = {}): Promise<LiveQuotaProbeSnapshot> {
  const execCommand = options.execCommand ?? execFileAsync;
  const agyBin = options.execCommand ? join(context.homeDir, '.local', 'bin', 'agy') : await resolveAgyBinary(context.homeDir, options.pathEnv);

  if (!agyBin) {
    return {
      provider: 'antigravity',
      status: 'unavailable',
      planLabel: 'Antigravity',
      windows: [],
      errorCode: 'AGY_NOT_FOUND',
      errorDetail: 'CLI binary agy not found',
      fetchedAtMs: context.nowMs,
      retryAfterMs: null,
    };
  }

  try {
    const { stdout } = await execCommand(agyBin, ['usage', '--json'], {
      timeout: AGY_TIMEOUT_MS,
      maxBuffer: AGY_MAX_BUFFER,
      env: buildAgyChildEnv(context.homeDir),
    });

    const { planLabel, windows } = parseAntigravityQuotaOutput(stdout);
    return {
      provider: 'antigravity',
      status: 'ok',
      planLabel,
      windows,
      errorCode: null,
      errorDetail: null,
      fetchedAtMs: context.nowMs,
      retryAfterMs: null,
    };
  } catch (error) {
    return {
      provider: 'antigravity',
      status: 'unavailable',
      planLabel: 'Antigravity',
      windows: [],
      errorCode: 'AGY_USAGE_FAILED',
      errorDetail: mapAgyExecErrorDetail(error),
      fetchedAtMs: context.nowMs,
      retryAfterMs: null,
    };
  }
}
