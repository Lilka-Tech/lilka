import { createHash } from 'node:crypto';
import { z } from 'zod';
import { omitDefaults, parseYamlObject, serializeYamlObject } from './dotagents-yaml.codec';

// biome-ignore-start lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.

export const DOTAGENTS_HOOK_PACKAGE_SCHEMA_VERSION = 1 as const;

/** A hook bundle only references files inside its own package directory. */
export function isRelativeHookPackagePath(value: string): boolean {
  if (!value || value.startsWith('/') || value.includes('\\')) return false;
  return !value.split('/').some((segment) => segment === '..');
}

function addRelativePathIssue(ctx: z.RefinementCtx, value: string, path: PropertyKey[], label: string): void {
  if (isRelativeHookPackagePath(value)) return;
  ctx.addIssue({
    code: 'custom',
    message: `${label} must be a relative path without '..' segments or backslashes: ${value}`,
    path,
  });
}

// ---------------------------------------------------------------------------
// bundle.yaml
// ---------------------------------------------------------------------------

export const DotAgentsHookBundleHookSchema = z
  .object({
    name: z.string().min(1),
    file: z.string().min(1),
  })
  .passthrough();

export type DotAgentsHookBundleHook = z.infer<typeof DotAgentsHookBundleHookSchema>;

export const DotAgentsHookBundleRequiresSchema = z
  .object({
    secrets: z.array(z.string().min(1)).default([]),
    models: z.array(z.string().min(1)).default([]),
  })
  .passthrough();

export type DotAgentsHookBundleRequires = z.infer<typeof DotAgentsHookBundleRequiresSchema>;

const DotAgentsHookBundleBaseSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_HOOK_PACKAGE_SCHEMA_VERSION),
    name: z.string().min(1),
    version: z.string().min(1),
    description: z.string().default(''),
    dialect: z.enum(['dotagents', 'claude-code', 'codex']).default('dotagents'),
    capabilities: z.array(z.string().min(1)).default([]),
    hooks: z.array(DotAgentsHookBundleHookSchema).min(1),
    files: z.array(z.string().min(1)).default([]),
    requires: DotAgentsHookBundleRequiresSchema.optional(),
    publisher: z.string().nullable().optional(),
    license: z.string().nullable().optional(),
    tags: z.array(z.string().min(1)).default([]),
  })
  .passthrough();

export const DotAgentsHookBundleSchema = DotAgentsHookBundleBaseSchema.superRefine((doc, ctx) => {
  const seen = new Set<string>();
  doc.hooks.forEach((hook, index) => {
    if (seen.has(hook.name)) {
      ctx.addIssue({ code: 'custom', message: `Duplicate hook name: ${hook.name}`, path: ['hooks', index, 'name'] });
    }
    seen.add(hook.name);
    addRelativePathIssue(ctx, hook.file, ['hooks', index, 'file'], 'Hook file');
  });
  doc.files.forEach((file, index) => {
    addRelativePathIssue(ctx, file, ['files', index], 'Bundle file');
  });
});

export type DotAgentsHookBundleDocument = z.infer<typeof DotAgentsHookBundleSchema>;

const HOOK_BUNDLE_MANAGED_KEYS = Object.keys(DotAgentsHookBundleBaseSchema.shape);

export function parseHookBundleYaml(source: string): DotAgentsHookBundleDocument {
  return DotAgentsHookBundleSchema.parse(parseYamlObject(source));
}

export function serializeHookBundleYaml(doc: DotAgentsHookBundleDocument, existingSource?: string | null): string {
  const normalized = DotAgentsHookBundleSchema.parse(doc);
  const compact = omitDefaults(normalized, {
    description: '',
    dialect: 'dotagents',
    capabilities: [],
    files: [],
    publisher: null,
    license: null,
    tags: [],
  });
  compact.schema = normalized.schema ?? DOTAGENTS_HOOK_PACKAGE_SCHEMA_VERSION;
  compact.name = normalized.name;
  compact.version = normalized.version;
  compact.hooks = normalized.hooks;
  return serializeYamlObject(compact, { existingSource, managedKeys: HOOK_BUNDLE_MANAGED_KEYS });
}

// ---------------------------------------------------------------------------
// bindings.yaml
// ---------------------------------------------------------------------------

export const DotAgentsHookBindingEntrySchema = z
  .object({
    name: z.string().min(1),
    version: z.string().min(1).optional(),
  })
  .passthrough();

export type DotAgentsHookBindingEntry = z.infer<typeof DotAgentsHookBindingEntrySchema>;

export const DotAgentsHookBindingScopeSchema = z
  .object({
    bundles: z.array(DotAgentsHookBindingEntrySchema).default([]),
    resolution: z.enum(['compose', 'override']).default('compose'),
  })
  .passthrough();

export type DotAgentsHookBindingScope = z.infer<typeof DotAgentsHookBindingScopeSchema>;

export const DotAgentsHookBindingsSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_HOOK_PACKAGE_SCHEMA_VERSION),
    project: DotAgentsHookBindingScopeSchema.optional(),
    agents: z.record(z.string(), DotAgentsHookBindingScopeSchema).optional(),
    subprojects: z.record(z.string(), DotAgentsHookBindingScopeSchema).optional(),
  })
  .passthrough();

export type DotAgentsHookBindingsDocument = z.infer<typeof DotAgentsHookBindingsSchema>;

const HOOK_BINDINGS_MANAGED_KEYS = ['schema', 'project', 'agents', 'subprojects'] as const;

function compactBindingScope(scope: DotAgentsHookBindingScope): Record<string, unknown> {
  return omitDefaults(scope, { bundles: [], resolution: 'compose' });
}

export function parseHookBindingsYaml(source: string): DotAgentsHookBindingsDocument {
  return DotAgentsHookBindingsSchema.parse(parseYamlObject(source));
}

export function serializeHookBindingsYaml(doc: DotAgentsHookBindingsDocument, existingSource?: string | null): string {
  const normalized = DotAgentsHookBindingsSchema.parse(doc);
  const payload: Record<string, unknown> = { schema: normalized.schema ?? DOTAGENTS_HOOK_PACKAGE_SCHEMA_VERSION };
  if (normalized.project) payload.project = compactBindingScope(normalized.project);
  if (normalized.agents) {
    payload.agents = Object.fromEntries(Object.entries(normalized.agents).map(([key, scope]) => [key, compactBindingScope(scope)]));
  }
  if (normalized.subprojects) {
    payload.subprojects = Object.fromEntries(Object.entries(normalized.subprojects).map(([key, scope]) => [key, compactBindingScope(scope)]));
  }
  return serializeYamlObject(payload, { existingSource, managedKeys: HOOK_BINDINGS_MANAGED_KEYS });
}

// ---------------------------------------------------------------------------
// hooks.lock.yaml
// ---------------------------------------------------------------------------

export const DOTAGENTS_HOOK_PACKAGE_DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

export const DotAgentsHookLockPackageSchema = z
  .object({
    name: z.string().min(1),
    version: z.string().min(1),
    digest: z.string().regex(DOTAGENTS_HOOK_PACKAGE_DIGEST_PATTERN),
    source: z.string().min(1).optional(),
    path: z.string().min(1),
    installed_at: z.string().min(1).optional(),
  })
  .passthrough();

export type DotAgentsHookLockPackage = z.infer<typeof DotAgentsHookLockPackageSchema>;

const DotAgentsHookLockfileBaseSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_HOOK_PACKAGE_SCHEMA_VERSION),
    packages: z.array(DotAgentsHookLockPackageSchema),
  })
  .passthrough();

export const DotAgentsHookLockfileSchema = DotAgentsHookLockfileBaseSchema.superRefine((doc, ctx) => {
  const seen = new Set<string>();
  doc.packages.forEach((pkg, index) => {
    const identity = `${pkg.name}\0${pkg.version}`;
    if (seen.has(identity)) {
      ctx.addIssue({ code: 'custom', message: `Duplicate lockfile package identity: ${pkg.name}@${pkg.version}`, path: ['packages', index] });
    }
    seen.add(identity);
  });
});

export type DotAgentsHookLockfileDocument = z.infer<typeof DotAgentsHookLockfileSchema>;

const HOOK_LOCKFILE_MANAGED_KEYS = Object.keys(DotAgentsHookLockfileBaseSchema.shape);

export function parseHookLockfileYaml(source: string): DotAgentsHookLockfileDocument {
  return DotAgentsHookLockfileSchema.parse(parseYamlObject(source));
}

export function serializeHookLockfileYaml(doc: DotAgentsHookLockfileDocument, existingSource?: string | null): string {
  const normalized = DotAgentsHookLockfileSchema.parse(doc);
  const compact = omitDefaults(normalized);
  compact.schema = normalized.schema ?? DOTAGENTS_HOOK_PACKAGE_SCHEMA_VERSION;
  compact.packages = normalized.packages.map((pkg) => omitDefaults(pkg));
  return serializeYamlObject(compact, { existingSource, managedKeys: HOOK_LOCKFILE_MANAGED_KEYS });
}

// ---------------------------------------------------------------------------
// Content digest
// ---------------------------------------------------------------------------

/** Stable `sha256:<hex>` over sorted `path + '\0' + content + '\0'` entries. */
export function hookBundleDigest(files: Record<string, string>): string {
  const hash = createHash('sha256');
  for (const path of Object.keys(files).sort()) {
    hash.update(`${path}\0${files[path]}\0`);
  }
  return `sha256:${hash.digest('hex')}`;
}

// biome-ignore-end lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.
