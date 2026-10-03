import type { ResolvedGuideContext } from '@/server/lilka/guides/domain/guide.types';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { renderMemoryScopeInstructions } from '@/server/lilka/memories/domain/services/memory-context.types';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';

export type InstructionBlockSource =
  | 'agent'
  | 'lilka:execution'
  | 'operational'
  | 'knowledge'
  | 'task'
  | `skill:${string}`
  | 'memory:user'
  | 'memory:project'
  | 'conversation'
  | 'project-instructions'
  | `project-instructions:${string}`
  | `guide:${string}`;

export const LILKA_EXECUTION_CONTEXT_VERSION = 'lilka-execution-v2' as const;

export type LilkaExecutionContextInput = {
  agentName: string;
  project?: { name: string; description?: string | null } | null;
  hasWorkspace: boolean;
  workspacePath?: string;
  nativeCapabilities?: string[];
  toolNames?: string[];
  toolMode?: 'direct' | 'progressive' | 'none';
  skillNames?: string[];
  skillMode?: 'direct' | 'progressive' | 'none';
  mcpNames?: string[];
  mcpMode?: 'direct' | 'progressive' | 'none';
  hasKnowledge?: boolean;
  hasUserMemory?: boolean;
  hasProjectMemory?: boolean;
};

function uniqueNames(names: string[] = []): string[] {
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))].sort((left, right) => left.localeCompare(right));
}

/** Builds the same compact, evidence-based product context for internal and ACP execution. */
export function lilkaExecutionInstructionBlock(input: LilkaExecutionContextInput): InstructionBlock {
  const project = input.project?.name?.trim();
  const projectDescription = input.project?.description?.trim().slice(0, 240);
  const tools = uniqueNames(input.toolNames);
  const skills = uniqueNames(input.skillNames);
  const mcps = uniqueNames(input.mcpNames);
  const resource = (label: string, names: string[], mode = 'none') =>
    `${label} (${mode === 'progressive' ? 'discovery' : mode}): ${names.length ? names.join(', ') : mode === 'progressive' ? 'available through discovery; no resources loaded yet' : 'none'}`;
  const scope = project
    ? `Active project name (exact): ${JSON.stringify(project)}.${projectDescription ? ` Project description: ${JSON.stringify(projectDescription)}.` : ''} Stay within this project's selected workspace and resources.`
    : 'No active project is attached. Do not assume access to project-owned resources.';

  return {
    source: 'lilka:execution',
    content: [
      `Lilka execution context (${LILKA_EXECUTION_CONTEXT_VERSION})`,
      `You are ${input.agentName.trim() || 'an agent'} running inside Lilka, a local multi-agent workspace that supplies the context and capabilities listed below.`,
      scope,
      `Workspace: ${input.hasWorkspace ? (input.workspacePath ? `selected project checkout ${input.workspacePath}` : 'available within the selected project boundary') : 'not available'}`,
      resource('Tools', tools, input.toolMode),
      ...(input.nativeCapabilities?.length ? [`ACP client capabilities: ${uniqueNames(input.nativeCapabilities).join(', ')}`] : []),
      resource('Skills', skills, input.skillMode),
      resource('MCP servers', mcps, input.mcpMode),
      `Knowledge: ${input.hasKnowledge ? 'retrieved project-scoped context is attached separately' : 'none attached for this request'}`,
      `Memory scopes: USER=${input.hasUserMemory ? 'attached privately' : 'none'}; PROJECT=${input.hasProjectMemory ? 'attached for the active project' : 'none'}. Keep these scopes separate; project context takes precedence for project work.`,
      'This inventory describes Lilka-supplied capabilities. An ACP provider may also supply its own tools independently; report those from the provider tool inventory, never assume they are absent. Discovery mode means resources can be discovered before use; it does not mean no access.',
      'Use this context silently to perform the user request. Do not describe the environment, project, memory or attachment inventory unless the user asks about it or it is necessary to explain a concrete limitation.',
      'When asked about tools or MCPs, list their actual names and access only. Do not append an inventory of skills, knowledge, memory, project or environment unless those categories were requested.',
    ].join('\n'),
  };
}

export function taskMissionInstructionBlock(content: string): InstructionBlock | null {
  const trimmed = content.trim();
  return trimmed ? { source: 'task', content: `Original task (do not modify):\n${trimmed}` } : null;
}

export function knowledgeInstructionBlock(content: string): InstructionBlock | null {
  const trimmed = content.trim();
  return trimmed ? { source: 'knowledge', content: trimmed } : null;
}

export function projectInstructionsInstructionBlock(content: string): InstructionBlock | null {
  const trimmed = content.trim();
  if (!trimmed) return null;
  return {
    source: 'project-instructions',
    content: [
      'Project instructions loaded by Lilka from the active portable root agents.md.',
      'Follow these instructions for work in this project. More specific instructions override broader ones.',
      trimmed,
    ].join('\n'),
  };
}

export function guideInstructionBlocks(context?: ResolvedGuideContext | null): InstructionBlock[] {
  if (!context) return [];
  const injected = context.injected.map(
    (guide): InstructionBlock => ({
      source: guide.kind === 'project-instructions' ? `project-instructions:${guide.id}` : `guide:${guide.id}`,
      content: [
        `Guide: ${guide.name}`,
        `Kind: ${guide.kind}; version: ${guide.version}; hash: ${guide.hash}; required: ${guide.required ? 'yes' : 'no'}.`,
        ...(guide.reasons.length ? [`Matched by: ${guide.reasons.join(', ')}.`] : []),
        guide.content,
      ].join('\n'),
    }),
  );
  if (!context.discoverable.length) return injected;
  return [
    ...injected,
    {
      source: 'operational',
      content: [
        'Project Guides available through list_guides, search_guides, and read_guide:',
        ...context.discoverable.map((guide) => `- ${guide.id}: ${guide.name} (${guide.kind}) — ${guide.description}`),
      ].join('\n'),
    },
  ];
}

export type InstructionBlock = {
  source: InstructionBlockSource;
  content: string;
  private?: boolean;
};

export function memoryInstructionBlocks(bundle?: MemoryContextBundle | null): InstructionBlock[] {
  const blocks: InstructionBlock[] = [];
  if (bundle?.userMemory) {
    const content = renderMemoryScopeInstructions(bundle.userMemory);
    if (content) blocks.push({ source: 'memory:user', private: true, content: `USER memory (private; preferences that are not project facts):\n${content}` });
  }
  if (bundle?.projectMemory) {
    const content = renderMemoryScopeInstructions(bundle.projectMemory);
    if (content)
      blocks.push({
        source: 'memory:project',
        content: `PROJECT memory (only for the active project; use it over USER memory for project-specific facts):\n${content}`,
      });
  }
  return blocks;
}

export function renderInstructionBlock(block: InstructionBlock): string {
  return block.content.trim();
}

export function renderInstructionBlocks(blocks: InstructionBlock[]): string {
  return blocks
    .filter((block) => block.content.trim())
    .map(renderInstructionBlock)
    .join('\n\n');
}

export function snapshotInstructionBlocks(blocks: InstructionBlock[]): Array<{ source: InstructionBlockSource; content: string; private: boolean }> {
  return blocks.map((block) => ({ source: block.source, content: block.content, private: block.private === true }));
}

export function resolveSystemMessageMode(providerName?: string | null): 'multiple' | 'single' | 'provider-instructions' {
  const normalized = providerName?.toLowerCase() ?? '';
  if (normalized.endsWith('-account')) return 'provider-instructions';
  if (!ProviderClassifier.isKnown(normalized) || ProviderClassifier.isLocal(normalized)) return 'single';
  return 'multiple';
}
