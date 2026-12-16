import { createHash } from 'node:crypto';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { redactProjectSnapshotText } from '@/server/shared/helpers/project-snapshot-security.helper';

const HTTPS_WITH_CREDS = /^(https?):\/\/(?:[^@/]+@)(.+)$/i;
const GIT_SSH_PATTERN = /^git@[^:]+:[^\s]+$/;
const SSH_URL_PATTERN = /^ssh:\/\/[^\s]+$/i;
const HTTP_PATTERN = /^https?:\/\/[^\s]+$/;

export function isValidGitRemoteUrl(url: string): boolean {
  const trimmed = url.trim();
  return HTTP_PATTERN.test(trimmed) || GIT_SSH_PATTERN.test(trimmed) || SSH_URL_PATTERN.test(trimmed);
}

/** Strips embedded credentials and normalizes whitespace before sharing or persisting. */
export function sanitizeGitRemoteUrl(url: string): string {
  const trimmed = url.trim();
  const withoutCreds = trimmed.replace(HTTPS_WITH_CREDS, '$1://$2');
  return redactProjectSnapshotText(withoutCreds);
}

export function normalizeGitRemoteUrlForComparison(url: string): string {
  let normalized = sanitizeGitRemoteUrl(url)
    .replace(/\.git$/i, '')
    .toLowerCase();
  if (normalized.startsWith('git@')) {
    normalized = normalized.replace(':', '/');
  }
  return normalized;
}

export function buildStableGitOriginRef(projectId: string, key: string): string {
  const hash = createHash('sha256').update(`${projectId}:${key}`).digest('hex').slice(0, 16);
  return `git-origin:${hash}`;
}

export async function readGitRemoteUrl(cwd: string, remote = 'origin'): Promise<string | null> {
  const { stdout, exitCode } = await ExecHelper.execFile('git', ['remote', 'get-url', remote], { cwd, timeout: 5000 });
  if (exitCode !== null && exitCode !== 0) return null;
  const value = stdout.trim();
  return value || null;
}

export async function cloneGitRepository(url: string, destinationPath: string): Promise<{ output: string }> {
  if (!isValidGitRemoteUrl(url)) {
    throw new Error('URL de repositório inválida.');
  }
  const execResult = await ExecHelper.execFile('git', ['clone', '--depth=1', url, destinationPath], { timeout: 120_000 });
  if (execResult.exitCode !== null && execResult.exitCode !== 0) {
    throw new Error(execResult.stderr || execResult.stdout || 'Falha ao clonar repositório.');
  }
  return { output: (execResult.stdout || execResult.stderr || '').trim() };
}
