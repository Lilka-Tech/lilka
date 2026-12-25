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
  | `project-instructions:${string}`;

export const LILKA_EXECUTION_CONTEXT_VERSION = 'lilka-execution-v2' as const;

export type LilkaExecutionContextInput = {
  agentName: string;
  project?: { name: string; description?: string | null } | null;
  hasWorkspace: boolean;
  workspacePath?: string;
  activeGitBranch?: string | null;
  nativeCapabilities?: string[];
  toolNames?: string[];
  discoverableToolGroups?: string[];
  /** Effective permitted tool names available through discovery or direct exposure in this turn. */
  permittedToolNames?: string[];
  /** True when executing inside a Line work station where `send_task` is directly exposed. */
  isLineWorkStation?: boolean;
  /** True when running under an external ACP provider (defaults to Array.isArray(nativeCapabilities)). */
  isAcpProvider?: boolean;
  toolMode?: 'direct' | 'progressive' | 'tool_names' | 'none';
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

function uniqueGroupSlugs(groups: string[] = []): string[] {
  return [...new Set(groups.map((group) => group.trim()).filter((group) => Boolean(group) && !/\s/.test(group)))].sort((left, right) =>
    left.localeCompare(right),
  );
}

const OUTSIDE_CODE_MODE_ORCHESTRATION_TOOLS = ['create_task', 'wait_for_task', 'spawn_subagent_team', 'spawn_subagent'] as const;
const PROGRESSIVE_META_TOOL_NAMES = new Set(['list_tools', 'search_tools', 'execute_tools', 'execute_tool']);
const SCOPED_PERMITTED_TOOLS_MAX = 20;

function partitionOutsideCodeModeTools(directTools: ReadonlySet<string>, permittedTools: ReadonlySet<string>, isLineWorkStation: boolean) {
  const directOnly = isLineWorkStation && directTools.has('send_task') ? ['send_task'] : [];
  const viaSingleCall: string[] = [];
  for (const name of OUTSIDE_CODE_MODE_ORCHESTRATION_TOOLS) {
    if (!permittedTools.has(name)) continue;
    (directTools.has(name) ? directOnly : viaSingleCall).push(name);
  }
  return { directOnly, viaSingleCall };
}

function formatOutsideCodeModeHint(directTools: ReadonlySet<string>, permittedTools: ReadonlySet<string>, isLineWorkStation: boolean): string {
  const { directOnly, viaSingleCall } = partitionOutsideCodeModeTools(directTools, permittedTools, isLineWorkStation);
  const clauses = [
    ...(directOnly.length > 0 ? [`call ${directOnly.join('/')} directly (never via execute_tools)`] : []),
    ...(viaSingleCall.length > 0 ? [`call ${viaSingleCall.join('/')} via single-call execute_tools({ name, args }) outside code_mode`] : []),
  ];
  return clauses.length > 0 ? ` (${clauses.join('; ')})` : '';
}

function shouldAddLineWorkflowAnchor(isLineWorkStation: boolean, permittedTools: ReadonlySet<string>): boolean {
  return !isLineWorkStation && permittedTools.has('list_lines') && permittedTools.has('create_task');
}

function formatToolNamesDiscoveryLines(
  discoverablePermitted: readonly string[],
  outsideHint: string,
  isLineWorkStation: boolean,
  permittedTools: ReadonlySet<string>,
): string[] {
  const lines: string[] = [];
  if (discoverablePermitted.length > 0) {
    lines.push(
      `Available tool names (inspect description and parameters via search_tools({ names: [...] }) before calling with execute_tools): ${JSON.stringify(discoverablePermitted)}`,
    );
  }
  const guidanceParts = [
    'Tool-names discovery is active: before calling any tool whose parameters you have not inspected yet, call search_tools({ names: ["tool_a", "tool_b"], format: "typescript" }) (or list_tools({ group, format: "typescript" })) to read its description and parameters.',
    `Then run a single tool with execute_tools({ name, args }), or chain multiple await tools.<name>(args) calls in sequence/parallel with execute_tools({ code_mode: true, code })${outsideHint}.`,
  ];
  if (shouldAddLineWorkflowAnchor(isLineWorkStation, permittedTools)) {
    guidanceParts.push(
      'For any non-trivial or multi-requirement task, call list_lines first and delegate immediately via create_task (e.g. delivery-and-verify) with the complete verbatim requirements instead of editing files directly.',
    );
  }
  lines.push(guidanceParts.join(' '));
  return lines;
}

function formatProgressiveDiscoveryLines(input: LilkaExecutionContextInput, directToolList: readonly string[], toolGroups: readonly string[]): string[] {
  if (input.toolMode !== 'progressive' && input.toolMode !== 'tool_names') return [];
  const directTools = new Set(directToolList);
  const uniquePermitted = uniqueNames(input.permittedToolNames);
  const permittedTools = new Set([...directToolList, ...uniquePermitted]);
  const discoverablePermitted = uniquePermitted.filter((name) => !directTools.has(name) && !PROGRESSIVE_META_TOOL_NAMES.has(name));
  const isLineWorkStation = input.isLineWorkStation === true;
  const outsideHint = formatOutsideCodeModeHint(directTools, permittedTools, isLineWorkStation);

  const lines: string[] = [];
  if (toolGroups.length > 0) {
    lines.push(
      `Discoverable tool groups (pass slug to list_tools({ group }) or group:<slug> to search_tools): ${toolGroups.map((slug) => `group:${slug}`).join(', ')}`,
    );
  }

  if (input.toolMode === 'tool_names') {
    lines.push(...formatToolNamesDiscoveryLines(discoverablePermitted, outsideHint, isLineWorkStation, permittedTools));
    return lines;
  }

  if (discoverablePermitted.length > 0 && discoverablePermitted.length <= SCOPED_PERMITTED_TOOLS_MAX) {
    lines.push(`Permitted tools (execute via execute_tools; inspect signatures with search_tools({ names: [...] })): ${discoverablePermitted.join(', ')}`);
  }

  const guidanceParts = [
    'Progressive discovery is active: browse permitted tool groups with list_tools({}) (or list_tools({ group, format: "typescript" }) for group tools) and find tools by keyword, regex, or batch names: [...] with search_tools({ query, format: "typescript" }).',
    `Run a single tool with execute_tools({ name, args }), or chain multiple await tools.<name>(args) calls in sequence/parallel with execute_tools({ code_mode: true, code })${outsideHint}.`,
  ];
  lines.push(guidanceParts.join(' '));
  return lines;
}

function formatResourceInventoryLine(label: string, names: string[], mode = 'none'): string {
  const displayMode = mode === 'progressive' ? 'discovery' : mode === 'tool_names' ? 'tool-names discovery' : mode;
  const fallback = mode === 'progressive' || mode === 'tool_names' ? 'available through discovery; no resources loaded yet' : 'none';
  return `${label} (${displayMode}): ${names.length ? names.join(', ') : fallback}`;
}

function formatProjectScopeLine(project: LilkaExecutionContextInput['project']): string {
  const projectName = project?.name?.trim();
  if (!projectName) {
    return 'No active project is attached. Do not assume access to project-owned resources.';
  }
  const projectDescription = project?.description?.trim().slice(0, 240);
  const descriptionClause = projectDescription ? ` Project description: ${JSON.stringify(projectDescription)}.` : '';
  return `Active project name (exact): ${JSON.stringify(projectName)}.${descriptionClause} Stay within this project's selected workspace and resources.`;
}

function formatWorkspaceLine(hasWorkspace: boolean, workspacePath?: string): string {
  if (!hasWorkspace) return 'Workspace: not available';
  const detail = workspacePath ? `selected project checkout ${workspacePath}` : 'available within the selected project boundary';
  return `Workspace: ${detail}`;
}

function formatInventoryNote(isAcpProvider: boolean): string {
  if (!isAcpProvider) {
    return 'Discovery mode means resources can be discovered before use; it does not mean no access.';
  }
  return 'This inventory describes Lilka-supplied capabilities. An ACP provider may also supply its own tools independently; report those from the provider tool inventory, never assume they are absent. Discovery mode means resources can be discovered before use; it does not mean no access.';
}

function formatMemoryScopesLine(hasUserMemory?: boolean, hasProjectMemory?: boolean): string {
  const userScope = hasUserMemory ? 'attached privately' : 'none';
  const projectScope = hasProjectMemory ? 'attached for the active project' : 'none';
  return `Memory scopes: USER=${userScope}; PROJECT=${projectScope}. Keep these scopes separate; project context takes precedence for project work.`;
}

function formatOptionalMcpDiscoveryLines(mcpMode: LilkaExecutionContextInput['mcpMode'], mcps: readonly string[]): string[] {
  if (mcpMode !== 'progressive' || mcps.length === 0) return [];
  return [
    'MCP tools from these servers are part of the same discovery catalog: browse or search them with list_tools/search_tools and run them with execute_tools.',
  ];
}

function formatNativeCapabilitiesLines(nativeCapabilities?: string[]): string[] {
  if (!nativeCapabilities?.length) return [];
  return [`ACP client capabilities: ${uniqueNames(nativeCapabilities).join(', ')}`];
}

/** Builds the same compact, evidence-based product context for internal and ACP execution. */
export function lilkaExecutionInstructionBlock(input: LilkaExecutionContextInput): InstructionBlock {
  const tools = uniqueNames(input.toolNames);
  const toolGroups = uniqueGroupSlugs(input.discoverableToolGroups);
  const skills = uniqueNames(input.skillNames);
  const mcps = uniqueNames(input.mcpNames);
  const isAcpProvider = input.isAcpProvider ?? Array.isArray(input.nativeCapabilities);
  const knowledgeStatus = input.hasKnowledge ? 'retrieved project-scoped context is attached separately' : 'none attached for this request';

  return {
    source: 'lilka:execution',
    content: [
      `Lilka execution context (${LILKA_EXECUTION_CONTEXT_VERSION})`,
      `You are ${input.agentName.trim() || 'an agent'} running inside Lilka, a local multi-agent workspace that supplies the context and capabilities listed below.`,
      formatProjectScopeLine(input.project),
      formatWorkspaceLine(input.hasWorkspace, input.workspacePath),
      ...(input.activeGitBranch ? [`Active Git branch: ${input.activeGitBranch}`] : []),
      formatResourceInventoryLine('Tools', tools, input.toolMode),
      ...formatProgressiveDiscoveryLines(input, tools, toolGroups),
      ...formatNativeCapabilitiesLines(input.nativeCapabilities),
      formatResourceInventoryLine('Skills', skills, input.skillMode),
      formatResourceInventoryLine('MCP servers', mcps, input.mcpMode),
      ...formatOptionalMcpDiscoveryLines(input.mcpMode, mcps),
      `Knowledge: ${knowledgeStatus}`,
      formatMemoryScopesLine(input.hasUserMemory, input.hasProjectMemory),
      formatInventoryNote(isAcpProvider),
      'Use this context silently to perform the user request. Do not describe the environment, project, memory or attachment inventory unless the user asks about it or it is necessary to explain a concrete limitation.',
      'When asked about tools or MCPs, list their actual names and access only. Do not append an inventory of skills, knowledge, memory, project or environment unless those categories were requested.',
    ].join('\n'),
  };
}

export function taskMissionInstructionBlock(content: string): InstructionBlock | null {
  const trimmed = content.trim();
  return trimmed
    ? {
        source: 'task',
        content: `Original task (authoritative ground truth — verify directly against this specification; if any upstream plan or summary conflicts with it, this specification wins):\n${trimmed}`,
      }
    : null;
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
      'Session and project instructions loaded by Lilka (from agents.md, active lifecycle hooks, or parent session context).',
      'Follow these instructions for work in this session. More specific instructions override broader ones.',
      trimmed,
    ].join('\n'),
  };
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
