import { t as uiText } from '@/client/lilka/i18n';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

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
export function buildAgentPublication(agent: Record<string, unknown>, tools: Array<Record<string, unknown>>, engine?: { name: string; description: string; revision: number }) {
  const permissions = (agent.toolCallPermissions ?? []) as Array<Record<string, unknown>>;
  if (permissions.some((permission) => permission.kind !== 'tool')) throw new Error(uiText('marketplace.publication.unsupportedDependencies'));
  const toolRefs = permissions.map((permission) => {
    const tool = tools.find((candidate) => candidate.id === permission.toolId);
    if (!tool || typeof tool.name !== 'string') throw new Error(uiText('marketplace.publication.missingTool'));
    return tool.name;
  });
  const decisionGraph = agent.decisionGraph == null ? null : DecisionGraphV1Schema.parse(agent.decisionGraph);
  const model = agent.model as { interactionKind?: string } | null | undefined;
  if (decisionGraph && model && model.interactionKind !== 'choice') {
    throw new Error('Selecione um modelo System 1 para este Agent antes de publicar seu fluxo de decisão.');
  }
  if (decisionGraph?.nodes.some((node) => node.kind === 'tool' && !node.selectedCandidate)) {
    throw new Error('O fluxo System 1 contém uma Tool fixa local. Use uma Tool escolhida entre as autorizadas antes de publicar.');
  }
  const portableGraph = decisionGraph && {
    ...decisionGraph,
    nodes: decisionGraph.nodes.map((node) => (node.kind === 'tool' && node.selectedCandidate ? { ...node, toolId: 'selected' } : node)),
  };
  return {
    name: String(agent.name ?? ''),
    description: String(agent.description ?? ''),
    systemPrompt: agent.systemPrompt ?? null,
    temperature: agent.temperature ?? null,
    topP: agent.topP ?? null,
    presencePenalty: agent.presencePenalty ?? null,
    frequencyPenalty: agent.frequencyPenalty ?? null,
    toolRefs,
    ...(portableGraph ? { decisionGraph: portableGraph } : {}),
    ...(portableGraph && engine ? { decisionEngine: { name: engine.name, description: engine.description, revision: engine.revision } } : {}),
    modelPolicy: { requirements: { supportsTools: toolRefs.length > 0, ...(decisionGraph ? { interactionKind: 'choice' } : {}) } },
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
