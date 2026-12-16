import { existsSync, realpathSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';

const MODULE_EXTENSIONS = ['', '.ts', '.mts', '.js', '.mjs', '/index.ts', '/index.mts', '/index.js', '/index.mjs'] as const;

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

function hostZodEntrypoint(userRoot = resolveDotAgentsUserRoot()): string {
  const mirrored = join(resolve(userRoot), 'node_modules', 'zod', 'index.js');
  if (existsSync(mirrored)) return mirrored;
  return require.resolve('zod');
}

export function resolveDotAgentsSdkEntrypoint(userRoot = resolveDotAgentsUserRoot()): string {
  const repoEntry = repoSdkEntrypoint();
  if (existsSync(repoEntry)) return repoEntry;
  return join(userRoot, '.sdk', 'index.ts');
}

export function resolveDotAgentsAliasPath(specifier: string, userRoot = resolveDotAgentsUserRoot()): string {
  if (specifier === '@dotagents/sdk') {
    return resolveDotAgentsSdkEntrypoint(userRoot);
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

/**
 * Registers a Bun runtime resolver plugin so any `.agents/**\/*.ts` module can
 * import `@dotagents/sdk` and `@agents/*` portably without hardcoded user paths.
 */
export function registerDotAgentsModuleResolver(): void {
  if (pluginRegistered || typeof Bun === 'undefined' || typeof Bun.plugin !== 'function') return;
  pluginRegistered = true;
  Bun.plugin({
    name: 'dotagents-module-resolver',
    setup(build) {
      build.onResolve({ filter: /^@dotagents\/sdk$/ }, () => ({
        path: resolveDotAgentsSdkEntrypoint(resolveDotAgentsUserRoot()),
      }));
      build.onResolve({ filter: /^zod$/ }, () => ({
        path: hostZodEntrypoint(resolveDotAgentsUserRoot()),
      }));
      build.onResolve({ filter: /^@agents\/.+$/ }, (args) => ({
        path: resolveDotAgentsAliasPath(args.path, resolveDotAgentsUserRoot()),
      }));
    },
  });
}

function invalidateModuleCache(canonicalPath: string): void {
  if (typeof require === 'undefined' || !require.cache) return;
  const dir = dirname(canonicalPath);
  const isBarrel = basename(canonicalPath) === 'index.ts';
  const userHooksRoot = (() => {
    try {
      return realpathSync(join(resolveDotAgentsUserRoot(), 'hooks'));
    } catch {
      return join(resolveDotAgentsUserRoot(), 'hooks');
    }
  })();

  for (const key of Object.keys(require.cache)) {
    const baseKey = key.split('?')[0] ?? key;
    if (baseKey === canonicalPath || (isBarrel && (baseKey.startsWith(`${dir}/`) || baseKey.startsWith(`${userHooksRoot}/`)))) {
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
  const specifier = typeof Bun !== 'undefined' ? `${canonical}?v=${token}` : `${pathToFileURL(canonical).href}?v=${token}`;
  return (await import(specifier)) as TModule;
}

/**
 * Generates a standalone Bun `--preload` script used by isolated sandbox
 * subprocesses so they resolve `@dotagents/sdk` and `@agents/*` identically.
 */
export function buildDotAgentsPreloadSource(options: { userRoot: string; sdkEntrypoint: string }): string {
  const zodEntry = hostZodEntrypoint(options.userRoot);
  return `import { existsSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

const USER_ROOT = ${JSON.stringify(resolve(options.userRoot))};
const SDK_ENTRYPOINT = ${JSON.stringify(resolve(options.sdkEntrypoint))};
const ZOD_ENTRYPOINT = ${JSON.stringify(resolve(zodEntry))};
const EXTENSIONS = ['', '.ts', '.mts', '.js', '.mjs', '/index.ts', '/index.mts', '/index.js', '/index.mjs'];

Bun.plugin({
  name: 'dotagents-sandbox-resolver',
  setup(build) {
    build.onResolve({ filter: /^@dotagents\\/sdk$/ }, () => ({ path: SDK_ENTRYPOINT }));
    build.onResolve({ filter: /^zod$/ }, () => ({ path: ZOD_ENTRYPOINT }));
    build.onResolve({ filter: /^@agents\\/.+$/ }, (args) => {
      const subpath = args.path.slice('@agents/'.length);
      if (!subpath || subpath.startsWith('/') || subpath.includes('\\\\') || subpath.split('/').includes('..')) {
        throw new Error('Invalid @agents/ alias: ' + args.path);
      }
      for (const ext of EXTENSIONS) {
        const candidate = resolve(USER_ROOT, subpath + ext);
        const rel = relative(USER_ROOT, candidate);
        if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Alias escapes global root: ' + args.path);
        if (existsSync(candidate)) return { path: candidate };
      }
      throw new Error('Module not found for alias: ' + args.path);
    });
  },
});
`;
}
