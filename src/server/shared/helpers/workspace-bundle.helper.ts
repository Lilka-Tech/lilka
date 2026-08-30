import { readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

type WorkspaceBundleManifest = { version: 1; roots: string[] };

export function workspaceBundleManifestPath(bundlePath: string): string {
  return `${resolve(bundlePath)}.workspace.json`;
}

export async function writeWorkspaceBundleManifest(bundlePath: string, roots: string[]): Promise<void> {
  const manifest: WorkspaceBundleManifest = { version: 1, roots: [...new Set(roots.map((root) => resolve(root)))] };
  await writeFile(workspaceBundleManifestPath(bundlePath), `${JSON.stringify(manifest)}\n`, { mode: 0o600 });
}

export async function readWorkspaceBundleRoots(bundlePath: string): Promise<string[]> {
  try {
    return parseManifest(await readFile(workspaceBundleManifestPath(bundlePath), 'utf8'));
  } catch {
    return [];
  }
}

export function readWorkspaceBundleRootsSync(bundlePath: string): string[] {
  try {
    return parseManifest(readFileSync(workspaceBundleManifestPath(bundlePath), 'utf8'));
  } catch {
    return [];
  }
}

function parseManifest(raw: string): string[] {
  const parsed = JSON.parse(raw) as Partial<WorkspaceBundleManifest>;
  if (parsed.version !== 1 || !Array.isArray(parsed.roots)) return [];
  return parsed.roots.filter((root): root is string => typeof root === 'string' && root.length > 0).map((root) => resolve(root));
}
