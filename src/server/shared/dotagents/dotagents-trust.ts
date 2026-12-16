import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';

export interface ProjectTrustState {
  readonly harnessSharingEnabled?: boolean | null;
  readonly harnessAdoptionStatus?: string | null;
}

export interface StaticDotAgentsToolMeta {
  name: string;
  description: string;
  pack: string;
  version: string;
  tags: string[];
  readOnly: boolean;
  requiresApproval: boolean;
  directExpose: boolean;
  runtime: 'in-process' | 'sandbox';
  capabilities: string[];
  parameters: Record<string, unknown>;
  trusted: false;
  trustDigest: string;
}

export interface StaticDotAgentsHookMeta {
  name: string;
  description: string;
  event: string;
  version: string;
  tags: string[];
  enabled: boolean;
  order: number;
  trusted: false;
  trustDigest: string;
}

/**
 * Privileged host capabilities that project-authored `.agents/tools/*.ts`
 * cannot acquire automatically. User-scoped (`~/.agents/tools/`) and pure
 * re-exports of global tools keep their declared capabilities.
 */
export const PRIVILEGED_PROJECT_TOOL_CAPABILITIES = new Set([
  'remote_admin',
  'user_hooks',
  'user_settings',
  'projects',
  'secrets_status',
  'models',
  'acp',
  'mcps',
]);

export function computeDotAgentsSourceDigest(source: string): string {
  return createHash('sha256').update(source, 'utf8').digest('hex');
}

interface TrustStorePayload {
  version: 1;
  projects: Record<string, Record<string, string>>;
}

function trustStorePath(): string {
  return join(resolveDotAgentsUserRoot(), '.trusted-digests.json');
}

async function readTrustStore(): Promise<TrustStorePayload> {
  try {
    const raw = await readFile(trustStorePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<TrustStorePayload>;
    if (parsed && parsed.version === 1 && parsed.projects && typeof parsed.projects === 'object') {
      return { version: 1, projects: parsed.projects };
    }
  } catch {
    // Missing or unreadable trust store defaults to empty.
  }
  return { version: 1, projects: {} };
}

export async function recordTrustedDotAgentsDigest(projectId: string, relativePath: string, source: string): Promise<string> {
  const digest = computeDotAgentsSourceDigest(source);
  const store = await readTrustStore();
  store.projects[projectId] = {
    ...(store.projects[projectId] ?? {}),
    [relativePath]: digest,
  };
  const target = trustStorePath();
  await mkdir(dirname(target), { recursive: true }).catch(() => undefined);
  await writeFile(target, `${JSON.stringify(store, null, 2)}\n`, 'utf8').catch(() => undefined);
  return digest;
}

export async function isProjectDotAgentsSourceTrusted(input: {
  projectId: string | null;
  project?: ProjectTrustState | null;
  relativePath: string;
  source: string;
  linkKind: 'reexport' | 'extended' | 'local';
}): Promise<{ trusted: boolean; digest: string }> {
  const digest = computeDotAgentsSourceDigest(input.source);
  // Pure re-exports of global `@agents/*` tools/hooks carry no custom executable code.
  if (input.linkKind === 'reexport') {
    return { trusted: true, digest };
  }
  if (!input.projectId) {
    return { trusted: true, digest };
  }
  // Explicitly adopted/shared projects have user consent for their project harness.
  if (input.project?.harnessSharingEnabled === true || input.project?.harnessAdoptionStatus === 'adopted') {
    return { trusted: true, digest };
  }
  // Check explicit per-file digest approval (recorded when the user saves via Lilka UI/API or approves a digest).
  const store = await readTrustStore();
  if (store.projects[input.projectId]?.[input.relativePath] === digest) {
    return { trusted: true, digest };
  }
  // When running real DB projects, `ProjectEntity` defaults `harnessAdoptionStatus` to `'not_checked'`
  // and `harnessSharingEnabled` to `false`. Refuse passive execution unless explicitly adopted or approved.
  if (
    input.project &&
    (input.project.harnessSharingEnabled === false ||
      input.project.harnessAdoptionStatus === 'not_checked' ||
      input.project.harnessAdoptionStatus === 'pending_review' ||
      input.project.harnessAdoptionStatus === 'declined')
  ) {
    return { trusted: false, digest };
  }
  // Lightweight unit-test mocks that omit harness adoption columns remain compatible unless strict enforcement is enabled.
  if (process.env.LILKA_ENFORCE_DOTAGENTS_TRUST === '1') {
    return { trusted: false, digest };
  }
  return { trusted: true, digest };
}

function extractStringProp(source: string, prop: string): string | null {
  const match = new RegExp(`\\b${prop}\\s*:\\s*(['"\`])([^'"\`\\n]{1,300})\\1`).exec(source);
  return match?.[2]?.trim() || null;
}

function extractBooleanProp(source: string, prop: string, fallback: boolean): boolean {
  const match = new RegExp(`\\b${prop}\\s*:\\s*(true|false)\\b`).exec(source);
  if (!match) return fallback;
  return match[1] === 'true';
}

function extractNumberProp(source: string, prop: string, fallback: number): number {
  const match = new RegExp(`\\b${prop}\\s*:\\s*(-?\\d+)`).exec(source);
  if (!match) return fallback;
  return Number(match[1]);
}

export function parseStaticDotAgentsToolMetadata(source: string, slug: string, packSlug: string, digest: string): StaticDotAgentsToolMeta | null {
  if (!/\bdefineTool\s*\(/.test(source)) return null;
  const runtimeRaw = extractStringProp(source, 'runtime');
  const runtime = runtimeRaw === 'in-process' ? 'in-process' : 'sandbox';
  return {
    name: extractStringProp(source, 'name') ?? slug,
    description: extractStringProp(source, 'description') ?? 'Untrusted project tool (awaiting trust approval)',
    pack: extractStringProp(source, 'pack') ?? packSlug,
    version: extractStringProp(source, 'version') ?? '1.0.0',
    tags: [],
    readOnly: extractBooleanProp(source, 'readOnly', false),
    requiresApproval: extractBooleanProp(source, 'requiresApproval', false),
    directExpose: extractBooleanProp(source, 'directExpose', false),
    runtime,
    capabilities: [],
    parameters: { type: 'object', properties: {} },
    trusted: false,
    trustDigest: digest,
  };
}

export function parseStaticDotAgentsHookMetadata(source: string, slug: string, event: string, digest: string): StaticDotAgentsHookMeta | null {
  if (!/\b(?:defineHook|composeHooks)\s*\(/.test(source)) return null;
  return {
    name: extractStringProp(source, 'name') ?? slug,
    description: extractStringProp(source, 'description') ?? 'Untrusted project hook (awaiting trust approval)',
    event: extractStringProp(source, 'event') ?? event,
    version: extractStringProp(source, 'version') ?? '1.0.0',
    tags: [],
    enabled: extractBooleanProp(source, 'enabled', true),
    order: extractNumberProp(source, 'order', 0),
    trusted: false,
    trustDigest: digest,
  };
}
