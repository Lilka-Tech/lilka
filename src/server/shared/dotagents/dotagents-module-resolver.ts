import { existsSync, realpathSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';

const MODULE_EXTENSIONS = ['', '.ts', '.mts', '.js', '.mjs', '/index.ts', '/index.mts', '/index.js', '/index.mjs'] as const;
const LOCAL_EXTENSIONS = [...MODULE_EXTENSIONS, '.json'] as const;
const DOTAGENTS_NAMESPACE = 'dotagents';
const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/;

function toDotAgentsSpecifier(filePath: string, suffix = ''): string {
  return `${DOTAGENTS_NAMESPACE}:${filePath.replaceAll('\\', '/')}${suffix}`;
}

let pluginRegistered = false;
const moduleVersionByPath = new Map<string, string>();
let packMutationEpoch = 0;

/**
 * Advances the cache-busting epoch for pack barrels (`index.ts`) after a
 * sibling hook/tool file inside a pack changes without modifying `index.ts`.
 */
export function invalidateDotAgentsPackModules(): void {
  packMutationEpoch += 1;
}

function repoSdkEntrypoint(): string {
  return resolve(__dirname, '../../../shared/dotagents-sdk/index.ts');
}

function bundledRuntimeSdkEntrypoint(): string {
  return resolve(__dirname, '../dotagents-sdk/index.ts');
}

function dataDirSdkEntrypoint(): string {
  return join(resolveLilkaDataDirectory(), 'dotagents-sdk', 'index.ts');
}

const ZOD_SPECIFIER = 'zod';

export function resolveHostZodEntrypoint(): string {
  const runtimeNodeModules = resolve(__dirname, '../node_modules/zod/index.js');
  if (existsSync(runtimeNodeModules)) return runtimeNodeModules;
  const runtimeModules = resolve(__dirname, '../modules/zod/index.js');
  if (existsSync(runtimeModules)) return runtimeModules;
  return createRequire(__filename).resolve(ZOD_SPECIFIER);
}

export function resolveDotAgentsSdkEntrypoint(): string {
  const repoEntry = repoSdkEntrypoint();
  if (existsSync(repoEntry)) return repoEntry;
  const bundledEntry = bundledRuntimeSdkEntrypoint();
  if (existsSync(bundledEntry)) return bundledEntry;
  return dataDirSdkEntrypoint();
}

export function resolveDotAgentsAliasPath(specifier: string, userRoot = resolveDotAgentsUserRoot()): string {
  if (specifier === '@dotagents/sdk') {
    return resolveDotAgentsSdkEntrypoint();
  }
  if (!specifier.startsWith('@agents/')) {
    throw new Error(`Unsupported DotAgents alias specifier: ${specifier}`);
  }
  const subpath = specifier.slice('@agents/'.length);
  if (!subpath || subpath.startsWith('/') || subpath.includes('\\') || subpath.split('/').includes('..')) {
    throw new Error(`Invalid DotAgents alias path: ${specifier}`);
  }
  const canonicalRoot = resolve(userRoot);
  for (const suffix of MODULE_EXTENSIONS) {
    const candidate = resolve(canonicalRoot, `${subpath}${suffix}`);
    const rel = relative(canonicalRoot, candidate);
    if (rel.startsWith('..') || isAbsolute(rel)) {
      throw new Error(`DotAgents alias escapes global root: ${specifier}`);
    }
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`DotAgents module not found for alias "${specifier}" under ${canonicalRoot}`);
}

function resolveLocalRelativePath(importerPath: string, specifier: string): string | null {
  const baseDir = dirname(importerPath);
  for (const suffix of LOCAL_EXTENSIONS) {
    const candidate = resolve(baseDir, `${specifier}${suffix}`);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Registers a Bun runtime resolver plugin using the `dotagents:` namespace so
 * any `.agents/**\/*.ts` module resolves `@dotagents/sdk`, `zod`, `@agents/*`,
 * and relative sibling modules cleanly without any `.sdk/`, `node_modules/`, or
 * `tsconfig.json` inside `~/.agents/` or `{project}/.agents/`.
 */
export function registerDotAgentsModuleResolver(): void {
  if (pluginRegistered || typeof Bun === 'undefined' || typeof Bun.plugin !== 'function') return;
  pluginRegistered = true;
  Bun.plugin({
    name: 'dotagents-module-resolver',
    setup(build) {
      build.onResolve({ filter: /.*/, namespace: DOTAGENTS_NAMESPACE }, (args) => ({
        path: args.path,
        namespace: DOTAGENTS_NAMESPACE,
      }));
      build.onLoad({ filter: /.*/, namespace: DOTAGENTS_NAMESPACE }, async (args) => {
        const queryIdx = args.path.indexOf('?');
        const rawPath = queryIdx >= 0 ? args.path.slice(0, queryIdx) : args.path;
        const cleanPath = resolve(rawPath);
        const versionQuery = queryIdx >= 0 ? args.path.slice(queryIdx) : '';
        const sdkEntry = resolveDotAgentsSdkEntrypoint();
        const zodEntry = resolveHostZodEntrypoint();
        const userRoot = resolveDotAgentsUserRoot();

        const built = await Bun.build({
          entrypoints: [cleanPath],
          target: 'bun',
          format: 'esm',
          plugins: [
            {
              name: 'dotagents-import-rewriter',
              setup(inner) {
                inner.onResolve({ filter: /^@dotagents\/sdk$/ }, () => ({
                  path: toDotAgentsSpecifier(sdkEntry),
                  external: true,
                }));
                inner.onResolve({ filter: /^zod$/ }, () => ({
                  path: pathToFileURL(zodEntry).href,
                  external: true,
                }));
                inner.onResolve({ filter: /^@agents\/.+$/ }, (req) => {
                  const target = resolveDotAgentsAliasPath(req.path, userRoot);
                  return {
                    path: toDotAgentsSpecifier(target, versionQuery),
                    external: true,
                  };
                });
                inner.onResolve({ filter: /^\.\.?\// }, (req) => {
                  const hit = resolveLocalRelativePath(req.importer || cleanPath, req.path);
                  if (!hit) return undefined;
                  if (hit.endsWith('.json')) return { path: pathToFileURL(hit).href, external: true };
                  return {
                    path: toDotAgentsSpecifier(hit, versionQuery),
                    external: true,
                  };
                });
                inner.onResolve({ filter: /^[^./]/ }, (req) => {
                  if (
                    req.kind === 'entry-point-build' ||
                    req.kind === 'entry-point-run' ||
                    WINDOWS_DRIVE_PATH.test(req.path) ||
                    req.path.startsWith('\\\\') ||
                    req.path.startsWith('file://')
                  ) {
                    return undefined;
                  }
                  return {
                    path: req.path,
                    external: true,
                  };
                });
              },
            },
          ],
        });

        if (!built.success) {
          const message = built.logs.map((entry) => entry.message).join('\n') || `Failed to load DotAgents module: ${cleanPath}`;
          throw new Error(message);
        }

        return {
          contents: await built.outputs[0].text(),
          loader: 'js',
        };
      });
    },
  });
}

function resolveCanonicalHooksRoot(): string {
  const hooksDir = join(resolveDotAgentsUserRoot(), 'hooks');
  try {
    return realpathSync(hooksDir);
  } catch {
    return hooksDir;
  }
}

function shouldEvictCacheKey(baseKey: string, canonicalPath: string, barrelPrefixes: readonly string[]): boolean {
  if (baseKey === canonicalPath) return true;
  return barrelPrefixes.some((prefix) => baseKey.startsWith(prefix));
}

function invalidateModuleCache(canonicalPath: string): void {
  if (typeof require === 'undefined' || !require.cache) return;
  const dir = dirname(canonicalPath);
  const userHooksRoot = resolveCanonicalHooksRoot();
  const barrelPrefixes = basename(canonicalPath) === 'index.ts' ? [`${dir}${sep}`, `${dir}/`, `${userHooksRoot}${sep}`, `${userHooksRoot}/`] : [];

  for (const key of Object.keys(require.cache)) {
    const baseKey = key.split('?')[0] ?? key;
    if (shouldEvictCacheKey(baseKey, canonicalPath, barrelPrefixes)) {
      delete require.cache[key];
    }
  }
}

/**
 * Imports a DotAgents TypeScript module with resolver registration and
 * inode/mtime/size cache-busting so edits reload immediately while unchanged
 * modules remain cached across repeated catalog scans.
 */
export async function importDotAgentsModule<TModule extends Record<string, unknown> = Record<string, unknown>>(filePath: string): Promise<TModule> {
  registerDotAgentsModuleResolver();
  const absolute = resolve(filePath);
  const canonical = (() => {
    try {
      return realpathSync(absolute);
    } catch {
      return absolute;
    }
  })();
  const info = await stat(canonical).catch(() => null);
  const epochSuffix = basename(canonical) === 'index.ts' ? `-${packMutationEpoch}` : '';
  const token = info ? `${info.ino}-${Math.round(info.mtimeMs)}-${info.size}${epochSuffix}` : `0${epochSuffix}`;
  const prevToken = moduleVersionByPath.get(canonical);
  if (prevToken !== undefined && prevToken !== token) {
    invalidateModuleCache(canonical);
  }
  moduleVersionByPath.set(canonical, token);
  const specifier = typeof Bun !== 'undefined' ? toDotAgentsSpecifier(canonical, `?v=${token}`) : `${pathToFileURL(canonical).href}?v=${token}`;
  return (await import(specifier)) as TModule;
}

/**
 * Generates a standalone Bun `--preload` script used by isolated sandbox
 * subprocesses so they resolve `@dotagents/sdk`, `zod`, `@agents/*`, and
 * relative modules via the `dotagents:` namespace without requiring any
 * `.sdk/`, `node_modules/`, or `tsconfig.json` inside `.agents/`.
 */
export function buildDotAgentsPreloadSource(options: { userRoot: string; sdkEntrypoint: string }): string {
  const zodEntry = resolveHostZodEntrypoint();
  return `import { existsSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const USER_ROOT = ${JSON.stringify(resolve(options.userRoot))};
const SDK_ENTRYPOINT = ${JSON.stringify(resolve(options.sdkEntrypoint))};
const ZOD_ENTRYPOINT = ${JSON.stringify(pathToFileURL(resolve(zodEntry)).href)};
const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\\\/]/;
function toDotAgentsSpec(filePath: string, suffix = ''): string { return 'dotagents:' + filePath.replaceAll('\\\\', '/') + suffix; }
const EXTENSIONS = ['', '.ts', '.mts', '.js', '.mjs', '/index.ts', '/index.mts', '/index.js', '/index.mjs'];
const LOCAL_EXTENSIONS = [...EXTENSIONS, '.json'];

function resolveAlias(specifier: string): string {
  const subpath = specifier.slice('@agents/'.length);
  if (!subpath || subpath.startsWith('/') || subpath.includes('\\\\') || subpath.split('/').includes('..')) {
    throw new Error('Invalid @agents/ alias: ' + specifier);
  }
  for (const ext of EXTENSIONS) {
    const candidate = resolve(USER_ROOT, subpath + ext);
    const rel = relative(USER_ROOT, candidate);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Alias escapes global root: ' + specifier);
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('Module not found for alias: ' + specifier);
}

function resolveLocal(importerPath: string, specifier: string): string | null {
  const baseDir = dirname(importerPath);
  for (const ext of LOCAL_EXTENSIONS) {
    const candidate = resolve(baseDir, specifier + ext);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

Bun.plugin({
  name: 'dotagents-sandbox-resolver',
  setup(build) {
    build.onResolve({ filter: /.*/, namespace: 'dotagents' }, (args) => ({
      path: args.path,
      namespace: 'dotagents',
    }));
    build.onLoad({ filter: /.*/, namespace: 'dotagents' }, async (args) => {
      const queryIdx = args.path.indexOf('?');
      const cleanPath = resolve(queryIdx >= 0 ? args.path.slice(0, queryIdx) : args.path);
      const versionQuery = queryIdx >= 0 ? args.path.slice(queryIdx) : '';

      const built = await Bun.build({
        entrypoints: [cleanPath],
        target: 'bun',
        format: 'esm',
        plugins: [
          {
            name: 'dotagents-sandbox-import-rewriter',
            setup(inner) {
              inner.onResolve({ filter: /^@dotagents\\/sdk$/ }, () => ({
                path: toDotAgentsSpec(SDK_ENTRYPOINT),
                external: true,
              }));
              inner.onResolve({ filter: /^zod$/ }, () => ({
                path: ZOD_ENTRYPOINT,
                external: true,
              }));
              inner.onResolve({ filter: /^@agents\\/.+$/ }, (req) => ({
                path: toDotAgentsSpec(resolveAlias(req.path), versionQuery),
                external: true,
              }));
              inner.onResolve({ filter: /^\\.\\.?\\// }, (req) => {
                const hit = resolveLocal(req.importer || cleanPath, req.path);
                if (!hit) return undefined;
                if (hit.endsWith('.json')) return { path: pathToFileURL(hit).href, external: true };
                return { path: toDotAgentsSpec(hit, versionQuery), external: true };
              });
              inner.onResolve({ filter: /^[^./]/ }, (req) => {
                if (req.kind === 'entry-point-build' || req.kind === 'entry-point-run' || WINDOWS_DRIVE_PATH.test(req.path) || req.path.startsWith('\\\\\\\\') || req.path.startsWith('file://')) return undefined;
                return { path: req.path, external: true };
              });
            },
          },
        ],
      });

      if (!built.success) {
        throw new Error(built.logs.map((entry) => entry.message).join('\\n') || 'Failed to load sandbox module: ' + cleanPath);
      }

      return {
        contents: await built.outputs[0].text(),
        loader: 'js',
      };
    });
  },
});
`;
}
