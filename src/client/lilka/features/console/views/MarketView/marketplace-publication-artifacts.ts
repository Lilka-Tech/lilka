import { t as uiText } from '@/client/lilka/i18n';
import { redactProjectSnapshotText, redactProjectSnapshotValue } from '@/server/shared/helpers/project-snapshot-security.helper';
import { AgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';

const CREDENTIAL_URL_USERINFO_PATTERN = /\b([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+:[^/@\s]+@/gi;

function sanitizePublicationText(value: string): string {
  return redactProjectSnapshotText(value).replace(CREDENTIAL_URL_USERINFO_PATTERN, '$1<redacted>@');
}

function sanitizePublicationValue(value: unknown): unknown {
  const redacted = redactProjectSnapshotValue(value);
  return stripCredentialUrlUserinfo(redacted);
}

function stripCredentialUrlUserinfo(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(CREDENTIAL_URL_USERINFO_PATTERN, '$1<redacted>@');
  if (Array.isArray(value)) return value.map(stripCredentialUrlUserinfo);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, stripCredentialUrlUserinfo(v)]));
  }
  return value;
}

type SkillFile = { path: string; content: string };
type ScriptListing = { name: string; description?: string; args?: Record<string, string> };

/** Package actual files, including script entrypoints and support files. Never mutate the local skill. */
export function buildSkillPublicationContent(sourceFiles: SkillFile[], version: string): { files: SkillFile[]; scripts: ScriptListing[] } {
  if (!sourceFiles.length) throw new Error(uiText('console.the.selected.skill.has.no.files.to.publish.fa0781'));
  const seen = new Set<string>();
  const files = sourceFiles.map(({ path, content }) => {
    if (
      !path ||
      path.startsWith('/') ||
      path.includes('\\') ||
      path.split('/').some((part) => part === '..' || part === '.' || !part) ||
      /^[a-z]+:/i.test(path)
    ) {
      throw new Error(uiText('console.the.skill.contains.an.invalid.file.path.bf1da3'));
    }
    if (seen.has(path)) throw new Error(uiText('console.the.skill.contains.duplicate.file.paths.67ab70'));
    seen.add(path);
    return { path, content };
  });
  files.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  const manifest = files.find((file) => file.path === 'manifest.json');
  if (!manifest) return { files, scripts: [] };
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(manifest.content);
  } catch {
    throw new Error(uiText('console.the.skill.s.manifest.json.is.invalid.aeb2cd'));
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || (parsed.scripts !== undefined && !Array.isArray(parsed.scripts)))
    throw new Error(uiText('console.the.skill.s.manifest.json.is.invalid.aeb2cd'));
  const scripts = (parsed.scripts ?? []) as Array<{
    name?: unknown;
    description?: unknown;
    entrypoint?: unknown;
    arguments?: Array<{ name: string; description?: string }>;
  }>;
  const listings = scripts.map((script) => {
    if (typeof script.name !== 'string' || !script.name.trim() || typeof script.entrypoint !== 'string' || !seen.has(script.entrypoint))
      throw new Error(uiText('console.a.skill.script.has.no.valid.entry.file.1c43e4'));
    return {
      name: script.name,
      ...(typeof script.description === 'string' ? { description: script.description } : {}),
      ...(Array.isArray(script.arguments) ? { args: Object.fromEntries(script.arguments.map((arg) => [arg.name, arg.description ?? ''])) } : {}),
    };
  });
  manifest.content = JSON.stringify({ ...parsed, version }, null, 2) + '\n';
  return { files, scripts: listings };
}

/** Portable publication: credentials, local IDs and runtime state never leave this boundary. */
export function buildAgentPublication(agent: Record<string, unknown>, tools: Array<Record<string, unknown>>) {
  const permissions = (agent.toolCallPermissions ?? []) as Array<Record<string, unknown>>;
  if (permissions.some((permission) => permission.kind !== 'tool')) throw new Error(uiText('marketplace.publication.unsupportedDependencies'));
  const toolRefs = permissions.map((permission) => {
    const tool = tools.find((candidate) => candidate.id === permission.toolId);
    if (!tool || typeof tool.name !== 'string') throw new Error(uiText('marketplace.publication.missingTool'));
    return tool.name;
  });
  const ioProfileRaw = agent.ioProfile;
  const ioProfile = ioProfileRaw !== undefined && ioProfileRaw !== null ? AgentIoProfileSchema.parse(sanitizePublicationValue(ioProfileRaw)) : undefined;
  const executionSequence = Array.isArray(agent.executionSequence) ? agent.executionSequence : [];
  const sequenceKinds = executionSequence
    .map((entry) => (entry && typeof entry === 'object' && 'kind' in entry ? String((entry as { kind: unknown }).kind) : null))
    .filter((kind): kind is string => Boolean(kind));
  return {
    name: String(agent.name ?? ''),
    description: sanitizePublicationText(String(agent.description ?? '')),
    systemPrompt: typeof agent.systemPrompt === 'string' ? sanitizePublicationText(agent.systemPrompt) : (agent.systemPrompt ?? null),
    temperature: agent.temperature ?? null,
    topP: agent.topP ?? null,
    presencePenalty: agent.presencePenalty ?? null,
    frequencyPenalty: agent.frequencyPenalty ?? null,
    toolRefs,
    ...(ioProfile ? { ioProfile } : {}),
    modelPolicy: {
      requirements: {
        supportsTools: toolRefs.length > 0,
        ...(sequenceKinds.length ? { executionKinds: sequenceKinds } : {}),
        ...(ioProfile?.outputContract ? { outputContract: ioProfile.outputContract } : {}),
      },
    },
  };
}

export function buildAgencyPublication(agency: Record<string, unknown>, steps: Array<Record<string, unknown>>, agents: Array<Record<string, unknown>>) {
  const names = new Map(steps.map((step) => [step.id, String(step.name)]));
  if (new Set(names.values()).size !== steps.length) throw new Error(uiText('marketplace.publication.ambiguousSteps'));
  const ref = (id: unknown) => {
    if (!id) return null;
    const name = names.get(id);
    if (!name) throw new Error(uiText('marketplace.publication.missingStep'));
    return name;
  };
  const step = (item: Record<string, unknown>): Record<string, unknown> => {
    if (item.subAgencyId) throw new Error(uiText('marketplace.publication.nestedAgency'));
    const agent = item.agentId ? agents.find((candidate) => candidate.id === item.agentId) : undefined;
    if (item.agentId && !agent) throw new Error(uiText('marketplace.publication.missingAgent'));
    return {
      name: item.name,
      description: item.description,
      stepKind: item.stepKind,
      maxRetries: item.maxRetries,
      numberOfReexecutions: item.numberOfReexecutions,
      nextStepRefs: ((item.allowedNextStepIds ?? []) as string[]).map(ref),
      agentRef: agent?.name ?? null,
      parallelChildren: steps.filter((child) => child.parentId === item.id).map(step),
    };
  };
  return {
    name: agency.name,
    description: agency.description,
    outputFormat: agency.outputFormat,
    entryStepRef: ref(agency.entryStepId),
    steps: steps.filter((item) => !item.parentId).map(step),
  };
}
