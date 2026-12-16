import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, readFile, readlink, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';

const SDK_SOURCE_FILES = ['index.ts', 'context.types.ts', 'host-capabilities.types.ts', 'define-tool.ts', 'define-hook.ts'] as const;

/**
 * Self-contained runtime & type packages mirrored into `~/.agents/node_modules/`
 * so both `~/.agents/tsconfig.json` and `{project}/.agents/tsconfig.json` stay
 * 100% relative and work identically on macOS, Linux, and Windows for any user.
 */
const MIRRORED_PACKAGES = ['zod', '@types/node', 'undici-types', '@types/bun', 'bun-types'] as const;

export interface DotAgentsSdkVirtualFile {
  readonly path: string;
  readonly content: string;
}

function repoSdkDir(): string {
  return resolve(__dirname, '../../../shared/dotagents-sdk');
}

function resolveHostPackage(pkgName: string): { dir: string; version: string } | null {
  try {
    const pkgJsonPath = require.resolve(`${pkgName}/package.json`);
    const dir = dirname(pkgJsonPath);
    // Read version synchronously via require so digest stays deterministic and fast
    const pkg = require(pkgJsonPath) as { version?: string };
    return { dir, version: String(pkg.version ?? '0.0.0') };
  } catch {
    return null;
  }
}

async function writeAtomically(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temp, content, 'utf8');
  await rename(temp, path);
}

/**
 * Creates or updates a cross-platform directory link (`dir` symlink on POSIX,
 * NTFS `junction` on Windows — works cross-drive and without Admin rights).
 * Falls back to a recursive copy when symlinks are blocked by the filesystem.
 */
async function ensureDirectoryLink(targetPath: string, linkPath: string, allowCopyFallback: boolean): Promise<void> {
  const canonicalTarget = resolve(targetPath);
  const existing = await lstat(linkPath).catch(() => null);
  if (existing) {
    if (existing.isSymbolicLink()) {
      const currentTarget = await readlink(linkPath).catch(() => '');
      if (resolve(dirname(linkPath), currentTarget) === canonicalTarget) return;
      await unlink(linkPath).catch(() => undefined);
    } else {
      await rm(linkPath, { recursive: true, force: true });
    }
  }
  await mkdir(dirname(linkPath), { recursive: true });
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  try {
    await symlink(canonicalTarget, linkPath, linkType);
  } catch (error) {
    if (!allowCopyFallback) throw error;
    await cp(canonicalTarget, linkPath, { recursive: true, force: true });
  }
}

/**
 * Reads the canonical `@dotagents/sdk` source files from the repo so they can
 * be mirrored into `~/.agents/.sdk/` and injected into Workshop's Monaco editor.
 */
export async function readDotAgentsSdkSources(): Promise<DotAgentsSdkVirtualFile[]> {
  const root = repoSdkDir();
  const files: DotAgentsSdkVirtualFile[] = [];
  for (const name of SDK_SOURCE_FILES) {
    const content = await readFile(join(root, name), 'utf8');
    files.push({ path: name, content });
  }
  return files;
}

/**
 * Synchronizes `@dotagents/sdk` and self-contained type/runtime packages into
 * `~/.agents/` and manages 100%-relative, cross-OS `tsconfig.json` files for
 * both `~/.agents` and project `.agents` folders.
 */
@Injectable()
export class DotAgentsSdkSyncService {
  async syncUserSdk(userRoot = resolveDotAgentsUserRoot()): Promise<{ sdkRoot: string; digest: string; updated: boolean }> {
    const root = resolve(userRoot);
    const sdkRoot = join(root, '.sdk');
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

    await this.syncUserNodeModules(root);
    await mkdir(join(root, 'tools'), { recursive: true });
    await mkdir(join(root, 'hooks'), { recursive: true });
    await this.ensureUserTsconfig(root);
    return { sdkRoot, digest, updated };
  }

  /**
   * Mirrors `zod`, `@types/node`, `undici-types`, `@types/bun`, and `bun-types`
   * into `~/.agents/node_modules/` so no tsconfig ever references host repo paths.
   */
  private async syncUserNodeModules(userRoot: string): Promise<void> {
    const resolvedPackages = MIRRORED_PACKAGES.map((name) => ({ name, info: resolveHostPackage(name) })).filter(
      (entry): entry is { name: (typeof MIRRORED_PACKAGES)[number]; info: { dir: string; version: string } } => entry.info !== null,
    );
    const digest = createHash('sha256')
      .update(resolvedPackages.map(({ name, info }) => `${name}@${info.version}`).join('\n'))
      .digest('hex');

    const nodeModulesRoot = join(userRoot, 'node_modules');
    const stampPath = join(nodeModulesRoot, '.deps-digest');
    const currentDigest = await readFile(stampPath, 'utf8').catch(() => null);
    if (currentDigest?.trim() === digest) return;

    await mkdir(nodeModulesRoot, { recursive: true });
    for (const { name, info } of resolvedPackages) {
      const targetDir = join(nodeModulesRoot, ...name.split('/'));
      await rm(targetDir, { recursive: true, force: true });
      await mkdir(dirname(targetDir), { recursive: true });
      await cp(info.dir, targetDir, { recursive: true, force: true });
    }
    await writeAtomically(stampPath, `${digest}\n`);
  }

  /**
   * Keeps `~/.agents/tsconfig.json` 100% relative (zero absolute paths, zero
   * OS/user assumptions) so VSCode, Zed, Cursor, and `tsc` work on any machine.
   */
  async ensureUserTsconfig(userRoot = resolveDotAgentsUserRoot()): Promise<void> {
    const root = resolve(userRoot);
    const tsconfigPath = join(root, 'tsconfig.json');
    const content = `${JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2023',
          module: 'ESNext',
          moduleResolution: 'bundler',
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          baseUrl: '.',
          typeRoots: ['./node_modules/@types'],
          types: ['node', 'bun'],
          paths: {
            '@dotagents/sdk': ['./.sdk/index.ts'],
            '@agents/tools/*': ['./tools/*'],
            '@agents/hooks/*': ['./hooks/*'],
            '@agents/*': ['./*'],
          },
        },
        include: ['tools/**/*.ts', 'hooks/**/*.ts', '.sdk/**/*.ts'],
      },
      null,
      2,
    )}\n`;
    const existing = await readFile(tsconfigPath, 'utf8').catch(() => null);
    if (existing !== content) {
      await writeAtomically(tsconfigPath, content);
    }
  }

  /**
   * Generates a 100% portable, git-committable `{project}/.agents/tsconfig.json`
   * (zero absolute paths, works identically on macOS, Linux, and Windows) backed
   * by a gitignored `{project}/.agents/.sdk/` directory of cross-platform links.
   */
  async ensureProjectTsconfig(projectAgentsRoot: string, userRoot = resolveDotAgentsUserRoot()): Promise<void> {
    const projectRoot = resolve(projectAgentsRoot);
    const globalRoot = resolve(userRoot);
    await this.syncUserSdk(globalRoot);
    await mkdir(projectRoot, { recursive: true });

    // Remove legacy machine-specific tsconfig file if present
    await unlink(join(projectRoot, '.dotagents.tsconfig.json')).catch(() => undefined);

    const projectSdkRoot = join(projectRoot, '.sdk');
    await mkdir(projectSdkRoot, { recursive: true });
    await ensureDirectoryLink(join(globalRoot, '.sdk'), join(projectSdkRoot, 'sdk'), true);
    await ensureDirectoryLink(join(globalRoot, 'node_modules'), join(projectSdkRoot, 'node_modules'), true);
    await ensureDirectoryLink(join(globalRoot, 'tools'), join(projectSdkRoot, 'tools'), false).catch(() => undefined);
    await ensureDirectoryLink(join(globalRoot, 'hooks'), join(projectSdkRoot, 'hooks'), false).catch(() => undefined);

    const portableConfig = `${JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2023',
          module: 'ESNext',
          moduleResolution: 'bundler',
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          baseUrl: '.',
          typeRoots: ['./.sdk/node_modules/@types'],
          types: ['node', 'bun'],
          paths: {
            '@dotagents/sdk': ['./.sdk/sdk/index.ts'],
            '@agents/tools/*': ['./.sdk/tools/*'],
            '@agents/hooks/*': ['./.sdk/hooks/*'],
            zod: ['./.sdk/node_modules/zod'],
          },
        },
        include: ['tools/**/*.ts', 'hooks/**/*.ts'],
      },
      null,
      2,
    )}\n`;
    const portablePath = join(projectRoot, 'tsconfig.json');
    if ((await readFile(portablePath, 'utf8').catch(() => null)) !== portableConfig) {
      await writeAtomically(portablePath, portableConfig);
    }

    const gitignorePath = join(projectRoot, '.gitignore');
    const currentIgnore = await readFile(gitignorePath, 'utf8').catch(() => '');
    const cleanedEntries = currentIgnore
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && line !== '.dotagents.tsconfig.json');
    if (!cleanedEntries.includes('.sdk/')) {
      cleanedEntries.push('.sdk/');
    }
    const nextIgnore = `${cleanedEntries.join('\n')}\n`;
    if (currentIgnore !== nextIgnore) {
      await writeAtomically(gitignorePath, nextIgnore);
    }
  }
}

function computeDigest(files: readonly DotAgentsSdkVirtualFile[]): string {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(`${file.path}\0${file.content}\0`);
  }
  return hash.digest('hex');
}
