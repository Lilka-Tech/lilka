import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ActionSurfaceExtensionBinding } from '@/server/lilka/plugins/domain/action-surface/action-surface-extension.types';
import type { ActionSurfaceSandboxHandlerModule } from './action-surface-sandbox.types';

const HANDLER_METHODS = ['observe', 'discover', 'execute'] as const;

export function resolveSandboxEntryPath(componentDir: string, sandboxEntry: string): string {
  const root = resolve(componentDir);
  const entry = resolve(root, sandboxEntry);
  if (entry !== root && !entry.startsWith(`${root}${sep}`)) {
    throw new Error('sandboxEntry escapes the action-surface component directory');
  }
  return entry;
}

function assertHandlerModule(module: Record<string, unknown>): ActionSurfaceSandboxHandlerModule {
  for (const method of HANDLER_METHODS) {
    if (typeof module[method] !== 'function') {
      throw new Error(`Action surface sandbox handler must export async function "${method}"`);
    }
  }
  if (module.acceptResult !== undefined && typeof module.acceptResult !== 'function') {
    throw new Error('Action surface sandbox handler export "acceptResult" must be a function when present');
  }
  return module as ActionSurfaceSandboxHandlerModule;
}

export async function loadActionSurfaceSandboxHandler(
  binding: ActionSurfaceExtensionBinding,
  importModule: (entryPath: string) => Promise<Record<string, unknown>> = defaultImport,
): Promise<ActionSurfaceSandboxHandlerModule> {
  const sandboxEntry = binding.manifest.sandboxEntry;
  if (!sandboxEntry) throw new Error('sandboxEntry is required for sandbox action surfaces');
  if (!binding.componentDir) throw new Error('componentDir is required to load a sandbox action surface handler');
  const entryPath = resolveSandboxEntryPath(binding.componentDir, sandboxEntry);
  return assertHandlerModule(await importModule(entryPath));
}

async function defaultImport(entryPath: string): Promise<Record<string, unknown>> {
  return (await import(pathToFileURL(entryPath).href)) as Record<string, unknown>;
}
