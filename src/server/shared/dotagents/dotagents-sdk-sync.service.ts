import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';

const SDK_SOURCE_FILES = ['index.ts', 'context.types.ts', 'host-capabilities.types.ts', 'define-tool.ts', 'define-hook.ts'] as const;

export interface DotAgentsSdkVirtualFile {
  readonly path: string;
  readonly content: string;
}

export function resolveDotAgentsSdkStorageDir(): string {
  return join(resolveLilkaDataDirectory(), 'dotagents-sdk');
}

function resolveSdkSourceDir(): string {
  const candidates = [resolve(__dirname, '../../../shared/dotagents-sdk'), resolve(__dirname, '../dotagents-sdk'), resolveDotAgentsSdkStorageDir()];
  for (const dir of candidates) {
    if (existsSync(join(dir, 'index.ts'))) return dir;
  }
  return candidates[0];
}

async function writeAtomically(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temp, content, 'utf8');
  await rename(temp, path);
}

/**
 * Reads the canonical `@dotagents/sdk` source files from the repo (dev),
 * bundled desktop runtime (packaged Electron), or materialized data dir so
 * they can be materialized into Lilka's data directory and injected into
 * Workshop's Monaco editor.
 */
export async function readDotAgentsSdkSources(): Promise<DotAgentsSdkVirtualFile[]> {
  const root = resolveSdkSourceDir();
  const files: DotAgentsSdkVirtualFile[] = [];
  for (const name of SDK_SOURCE_FILES) {
    const content = await readFile(join(root, name), 'utf8');
    files.push({ path: name, content });
  }
  return files;
}

/**
 * Safely removes legacy Lilka-generated SDK/TypeScript scaffolding from an
 * `.agents/` root without touching user-owned files:
 * - `.sdk/`
 * - `node_modules/` ONLY when `.deps-digest` exists inside it (Lilka-generated)
 * - `tsconfig.json` ONLY when its content references `./.sdk/`
 * - `.dotagents.tsconfig.json` (legacy machine-specific tsconfig)
 * - `.sdk/` (and `.dotagents.tsconfig.json`) entries from `.gitignore`
 */
export async function cleanupLegacyAgentsSdkArtifacts(agentsRoot: string): Promise<{ removed: string[] }> {
  const root = resolve(agentsRoot);
  const rootStat = await lstat(root).catch(() => null);
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) return { removed: [] };

  const removed: string[] = [];

  const sdkDir = join(root, '.sdk');
  if (await lstat(sdkDir).catch(() => null)) {
    await rm(sdkDir, { recursive: true, force: true });
    removed.push('.sdk');
  }

  const nodeModulesDir = join(root, 'node_modules');
  const nodeModulesStat = await lstat(nodeModulesDir).catch(() => null);
  if (nodeModulesStat && !nodeModulesStat.isSymbolicLink() && nodeModulesStat.isDirectory()) {
    const digestStat = await lstat(join(nodeModulesDir, '.deps-digest')).catch(() => null);
    if (digestStat) {
      await rm(nodeModulesDir, { recursive: true, force: true });
      removed.push('node_modules');
    }
  }

  const tsconfigPath = join(root, 'tsconfig.json');
  const tsconfigStat = await lstat(tsconfigPath).catch(() => null);
  if (tsconfigStat && !tsconfigStat.isSymbolicLink() && tsconfigStat.isFile()) {
    const content = await readFile(tsconfigPath, 'utf8').catch(() => '');
    if (content.includes('./.sdk/')) {
      await unlink(tsconfigPath).catch(() => undefined);
      removed.push('tsconfig.json');
    }
  }

  const legacyMachineTsconfig = join(root, '.dotagents.tsconfig.json');
  if (await lstat(legacyMachineTsconfig).catch(() => null)) {
    await unlink(legacyMachineTsconfig).catch(() => undefined);
    removed.push('.dotagents.tsconfig.json');
  }

  const gitignorePath = join(root, '.gitignore');
  const gitignoreStat = await lstat(gitignorePath).catch(() => null);
  if (gitignoreStat && !gitignoreStat.isSymbolicLink() && gitignoreStat.isFile()) {
    const currentIgnore = await readFile(gitignorePath, 'utf8').catch(() => null);
    if (currentIgnore !== null) {
      const lines = currentIgnore.split(/\r?\n/);
      const filtered = lines.filter((line) => {
        const trimmed = line.trim();
        return trimmed !== '.sdk/' && trimmed !== '.dotagents.tsconfig.json';
      });
      if (filtered.length !== lines.length) {
        const nonEmpty = filtered.filter((line) => line.trim().length > 0);
        if (nonEmpty.length === 0) {
          await unlink(gitignorePath).catch(() => undefined);
        } else {
          await writeAtomically(gitignorePath, `${filtered.join('\n').replace(/\n+$/, '')}\n`);
        }
        removed.push('.gitignore:.sdk/');
      }
    }
  }

  return { removed };
}

/**
 * Materializes `@dotagents/sdk` exclusively inside Lilka's private application
 * data directory (`~/.config/lilkatech/lilka/dotagents-sdk/`) and cleans up any
 * legacy `.sdk/`, `node_modules/`, or `tsconfig.json` artifacts left inside
 * `~/.agents/` or `{project}/.agents/`.
 */
@Injectable()
export class DotAgentsSdkSyncService {
  async syncUserSdk(userRoot = resolveDotAgentsUserRoot()): Promise<{ sdkRoot: string; digest: string; updated: boolean }> {
    const root = resolve(userRoot);
    const sdkRoot = resolveDotAgentsSdkStorageDir();
    const sources = await readDotAgentsSdkSources();
    const digest = computeDigest(sources);
    const stampPath = join(sdkRoot, '.digest');
    const currentDigest = await readFile(stampPath, 'utf8').catch(() => null);
    let updated = false;

    if (currentDigest?.trim() !== digest) {
      await mkdir(sdkRoot, { recursive: true });
      for (const file of sources) {
        await writeAtomically(join(sdkRoot, file.path), file.content);
      }
      await writeAtomically(
        join(sdkRoot, 'package.json'),
        `${JSON.stringify(
          {
            name: '@dotagents/sdk',
            version: '1.0.0',
            type: 'module',
            main: './index.ts',
            types: './index.ts',
            exports: { '.': './index.ts' },
          },
          null,
          2,
        )}\n`,
      );
      await writeAtomically(stampPath, `${digest}\n`);
      updated = true;
    }

    await mkdir(join(root, 'tools'), { recursive: true });
    await mkdir(join(root, 'hooks'), { recursive: true });
    await cleanupLegacyAgentsSdkArtifacts(root);
    return { sdkRoot, digest, updated };
  }

  async cleanupLegacyAgentsSdkArtifacts(agentsRoot: string): Promise<{ removed: string[] }> {
    return cleanupLegacyAgentsSdkArtifacts(agentsRoot);
  }
}

function computeDigest(files: readonly DotAgentsSdkVirtualFile[]): string {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(`${file.path}\0${file.content}\0`);
  }
  return hash.digest('hex');
}
