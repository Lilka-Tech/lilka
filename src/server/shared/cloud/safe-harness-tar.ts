import * as tar from 'tar';

import { resolve } from 'node:path';

export function isSafeHarnessTarEntry(path: string): boolean {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized === '.' || normalized === '..') return false;
  if (normalized.startsWith('../') || normalized.includes('/../') || normalized.endsWith('/..')) return false;
  return true;
}

export type HarnessTarExtractLimits = {
  maxTotalBytes?: number;
  maxEntries?: number;
};

export async function extractHarnessTarArchive(
  archivePath: string,
  cwd: string,
  limits: HarnessTarExtractLimits = {},
): Promise<void> {
  const maxTotalBytes = limits.maxTotalBytes ?? 256 * 1024 * 1024;
  const maxEntries = limits.maxEntries ?? 10_000;
  let totalBytes = 0;
  let entries = 0;
  await tar.x({
    cwd,
    gzip: true,
    file: archivePath,
    filter: (path) => isSafeHarnessTarEntry(path),
    onentry: (entry) => {
      entries += 1;
      if (entries > maxEntries) throw new Error('Harness bundle exceeds entry limit');
      if (entry.type === 'SymbolicLink' || entry.type === 'Link') throw new Error('Harness bundle symbolic links are not allowed');
      totalBytes += entry.size ?? 0;
      if (totalBytes > maxTotalBytes) throw new Error('Harness bundle exceeds size limit');
    },
  });
}

export function assertSafeHarnessRelativePath(path: string): void {
  const normalized = path.replaceAll('\\', '/');
  if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:/.test(path) || normalized.split('/').includes('..')) {
    throw new Error(`Unsafe harness path: ${path}`);
  }
}

export function safeHarnessJoin(root: string, path: string): string {
  assertSafeHarnessRelativePath(path);
  const target = resolve(root, path);
  if (target !== root && !target.startsWith(`${root}/`)) throw new Error(`Harness path escapes its root: ${path}`);
  return target;
}

export function assertManifestResourcePaths(manifest: Record<string, unknown>): void {
  const resources = manifest.resources as Record<string, Array<{ path?: string }>> | undefined;
  if (!resources) return;
  for (const entries of Object.values(resources)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (typeof entry?.path === 'string') assertSafeHarnessRelativePath(entry.path);
    }
  }
}

export function assertPortableMcpArgs(args: string[] | undefined): string[] {
  return (args ?? []).map((arg) => {
    const trimmed = arg.trim();
    if (!trimmed) throw new Error('MCP stdio args must not be empty');
    if (trimmed.startsWith('/') || trimmed.startsWith('\\') || trimmed.includes('..')) {
      throw new Error(`MCP stdio arg is not portable: ${arg}`);
    }
    return arg;
  });
}
