import { createHash } from 'node:crypto';
import { isAbsolute, relative, sep } from 'node:path';
import type { HistoryPolicy, ProjectHistoryRule } from '../history.types';

function domain(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.hostname.toLowerCase().replace(/\.$/, '') : undefined;
  } catch {
    return undefined;
  }
}

function matchesDomain(host: string | undefined, rule: string): boolean {
  const value = rule.toLowerCase().replace(/\.$/, '');
  return !!host && (host === value || host.endsWith(`.${value}`));
}

/** Paths must be canonicalized by the capture authorization boundary first. */
function inside(file: string | undefined, folder: string): boolean {
  if (!file || !isAbsolute(file) || !isAbsolute(folder)) return false;
  const suffix = relative(folder, file);
  return suffix === '' || (suffix !== '..' && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix));
}

export function attributeHistoryProject(
  event: { appId?: string; url?: string; canonicalPath?: string },
  rules: readonly ProjectHistoryRule[],
): { projectId: string | null; ambiguous: boolean } {
  const projects = new Set(
    rules
      .filter(
        (rule) =>
          rule.authorized &&
          (rule.kind === 'app'
            ? event.appId === rule.value
            : rule.kind === 'domain'
              ? matchesDomain(domain(event.url), rule.value)
              : inside(event.canonicalPath, rule.value)),
      )
      .map((rule) => rule.projectId),
  );
  return { projectId: projects.size === 1 ? [...projects][0]! : null, ambiguous: projects.size > 1 };
}

export function captureAllowed(
  policy: HistoryPolicy,
  event: {
    appId?: string;
    url?: string;
    locked: boolean;
    suspended: boolean;
    idleSeconds: number;
    containsUnredactedSensitiveContent: boolean;
  },
): boolean {
  return (
    policy.enabled &&
    !event.locked &&
    !event.suspended &&
    event.idleSeconds < policy.idleSeconds &&
    !event.containsUnredactedSensitiveContent &&
    (!policy.excludedApps.length || !!event.appId?.trim()) &&
    !policy.excludedApps.includes(event.appId ?? '') &&
    (!policy.excludedDomains.length || domain(event.url) !== undefined) &&
    !policy.excludedDomains.some((rule) => matchesDomain(domain(event.url), rule))
  );
}

export function historyProcessingRoutes(input: {
  source: 'conversation' | 'execution' | 'computer-history' | 'chronicle';
  historyEnabled: boolean;
  chroniclesEnabled: boolean;
  isCurationExecution: boolean;
}): { memory: boolean; chronicle: boolean } {
  if (input.isCurationExecution || (input.source === 'computer-history' && !input.historyEnabled)) return { memory: false, chronicle: false };
  return {
    memory: input.source === 'computer-history' || input.source === 'chronicle',
    chronicle: input.chroniclesEnabled && input.source !== 'chronicle',
  };
}

/** Stable across task retries and source ordering; scope is part of the identity. */
export function curationBatchKey(input: {
  scopeType: string;
  scopeId: string;
  purpose: 'memory' | 'chronicle';
  sources: readonly { id: string; hash: string }[];
  reassessment?: { deletionId: string; writeId: string };
}): string {
  const sources = [...new Set(input.sources.map((source) => JSON.stringify([source.id, source.hash])))].sort();
  const identity: unknown[] = [input.scopeType, input.scopeId, input.purpose, sources];
  if (input.reassessment) identity.push(['reassessment-v1', input.reassessment.deletionId, input.reassessment.writeId]);
  return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}
