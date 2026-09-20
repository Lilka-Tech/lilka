import { materializeRuntimeProfileOverrides } from '@/server/shared/cognitive/runtime-behavior-profiles';
import type { AgentRuntimeBehaviorOverrides, AgentRuntimeProfileId } from '@/server/shared/types/agent-runtime-behavior';

export type InheritMode = 'inherit' | 'explicit';

export type ControllerBlockState = {
  mode: InheritMode;
  controllerMode: 'generative' | 'closed';
  executorKind: 'model' | 'decision';
  modelId: string;
  decisionModelId: string;
  closedEscalationMode: 'none' | 'generation';
};

export type ToolsBlockState = {
  mode: InheritMode;
  executorKind: 'model' | 'decision';
  modelId: string;
  decisionModelId: string;
  deniedToolNames: string;
};

export type AgentRuntimeBlockState = {
  controller: ControllerBlockState;
  tools: ToolsBlockState;
};

const defaultController = (): ControllerBlockState => ({
  mode: 'inherit',
  controllerMode: 'generative',
  executorKind: 'model',
  modelId: '',
  decisionModelId: '',
  closedEscalationMode: 'none',
});

const defaultTools = (): ToolsBlockState => ({
  mode: 'inherit',
  executorKind: 'model',
  modelId: '',
  decisionModelId: '',
  deniedToolNames: '',
});

export function controllerPromptsFromBlock(block: ControllerBlockState): Record<string, string> {
  if (block.controllerMode === 'closed') {
    return {
      controllerMode: 'closed',
      decisionModelId: block.decisionModelId,
      closedEscalationMode: block.closedEscalationMode,
    };
  }
  return {
    controllerMode: 'generative',
    executorKind: block.executorKind,
    ...(block.executorKind === 'model' && block.modelId ? { modelId: block.modelId } : {}),
    ...(block.executorKind === 'decision' && block.decisionModelId ? { decisionModelId: block.decisionModelId } : {}),
  };
}

export function toolsPromptsFromBlock(block: ToolsBlockState): Record<string, string> {
  const prompts: Record<string, string> = {
    executorKind: block.executorKind,
  };
  if (block.executorKind === 'model' && block.modelId) prompts.modelId = block.modelId;
  if (block.executorKind === 'decision' && block.decisionModelId) prompts.decisionModelId = block.decisionModelId;
  if (block.deniedToolNames.trim()) prompts.deniedToolNames = block.deniedToolNames.trim();
  return prompts;
}

function deltaPrompts(explicit: Record<string, string>, baseline: Record<string, string>): Record<string, string> {
  const delta: Record<string, string> = {};
  for (const [key, value] of Object.entries(explicit)) {
    if ((baseline[key] ?? '') !== value) delta[key] = value;
  }
  return delta;
}

export function buildOverridesFromBlocks(
  blocks: AgentRuntimeBlockState,
  projectControllerPrompts: Record<string, string>,
  projectToolsPrompts: Record<string, string>,
): AgentRuntimeBehaviorOverrides {
  const overrides: AgentRuntimeBehaviorOverrides = {};

  if (blocks.controller.mode === 'explicit') {
    const prompts = deltaPrompts(controllerPromptsFromBlock(blocks.controller), projectControllerPrompts);
    if (Object.keys(prompts).length) overrides['agent-controller'] = { enabled: true, prompts };
  }

  const toolsExplicit = toolsPromptsFromBlock(blocks.tools);
  const toolsDelta = deltaPrompts(toolsExplicit, projectToolsPrompts);
  const toolsInheritWithDeny =
    blocks.tools.mode === 'inherit' &&
    blocks.tools.deniedToolNames.trim() &&
    blocks.tools.deniedToolNames.trim() !== (projectToolsPrompts.deniedToolNames ?? '').trim();

  if (blocks.tools.mode === 'explicit' && Object.keys(toolsDelta).length) {
    overrides['tool-routing'] = { enabled: true, prompts: toolsDelta };
  } else if (toolsInheritWithDeny) {
    overrides['tool-routing'] = { enabled: true, prompts: { deniedToolNames: blocks.tools.deniedToolNames.trim() } };
  }

  return overrides;
}

export function parseControllerBlock(
  projectPrompts: Record<string, string>,
  profile: AgentRuntimeProfileId,
  overrides: AgentRuntimeBehaviorOverrides | null | undefined,
  agentModelId: string | null,
): ControllerBlockState {
  const profileOverrides = materializeRuntimeProfileOverrides(profile, { agentModelId });
  const merged = { ...projectPrompts, ...profileOverrides['agent-controller']?.prompts, ...overrides?.['agent-controller']?.prompts };
  const hasAgentOverride = Boolean(overrides?.['agent-controller']);
  const hasProfileOverride = Boolean(profileOverrides['agent-controller']) && profile !== 'inherit' && profile !== 'custom';
  if (!hasAgentOverride && !hasProfileOverride) return { ...defaultController(), mode: 'inherit' };

  const closed = merged.controllerMode === 'closed';
  return {
    mode: hasAgentOverride ? 'explicit' : 'inherit',
    controllerMode: closed ? 'closed' : 'generative',
    executorKind: merged.executorKind === 'decision' ? 'decision' : 'model',
    modelId: merged.modelId ?? '',
    decisionModelId: merged.decisionModelId ?? '',
    closedEscalationMode: merged.closedEscalationMode === 'generation' ? 'generation' : 'none',
  };
}

export function parseToolsBlock(
  projectPrompts: Record<string, string>,
  profile: AgentRuntimeProfileId,
  overrides: AgentRuntimeBehaviorOverrides | null | undefined,
  agentModelId: string | null,
): ToolsBlockState {
  const profileOverrides = materializeRuntimeProfileOverrides(profile, { agentModelId });
  const merged = { ...projectPrompts, ...profileOverrides['tool-routing']?.prompts, ...overrides?.['tool-routing']?.prompts };
  const agentEntry = overrides?.['tool-routing'];
  const onlyDeny =
    agentEntry?.prompts &&
    Object.keys(agentEntry.prompts).length === 1 &&
    agentEntry.prompts.deniedToolNames !== undefined &&
    !profileOverrides['tool-routing'];

  if (!agentEntry) {
    if (profileOverrides['tool-routing'] && profile !== 'inherit' && profile !== 'custom') {
      return {
        mode: 'inherit',
        executorKind: merged.executorKind === 'decision' ? 'decision' : 'model',
        modelId: merged.modelId ?? '',
        decisionModelId: merged.decisionModelId ?? '',
        deniedToolNames: merged.deniedToolNames ?? '',
      };
    }
    return defaultTools();
  }

  if (onlyDeny) {
    return {
      mode: 'inherit',
      executorKind: projectPrompts.executorKind === 'decision' ? 'decision' : 'model',
      modelId: projectPrompts.modelId ?? '',
      decisionModelId: projectPrompts.decisionModelId ?? '',
      deniedToolNames: agentEntry.prompts?.deniedToolNames ?? '',
    };
  }

  return {
    mode: 'explicit',
    executorKind: merged.executorKind === 'decision' ? 'decision' : 'model',
    modelId: merged.modelId ?? '',
    decisionModelId: merged.decisionModelId ?? '',
    deniedToolNames: merged.deniedToolNames ?? '',
  };
}

export function blockStateDirty(
  blocks: AgentRuntimeBlockState,
  projectController: Record<string, string>,
  projectTools: Record<string, string>,
  profile: AgentRuntimeProfileId,
  savedOverrides: AgentRuntimeBehaviorOverrides | null | undefined,
  savedProfile: AgentRuntimeProfileId,
): boolean {
  const built = buildOverridesFromBlocks(blocks, projectController, projectTools);
  const profileChanged = profile !== savedProfile;
  const overridesChanged = JSON.stringify(built) !== JSON.stringify(savedOverrides ?? {});
  return profileChanged || overridesChanged;
}

/** Blocks save when closed loop is explicit but no decision model is selected. */
export function runtimeBlockSaveBlockedReason(blocks: AgentRuntimeBlockState): 'closed-needs-model' | null {
  if (blocks.controller.mode !== 'explicit' || blocks.controller.controllerMode !== 'closed') return null;
  if (!blocks.controller.decisionModelId.trim()) return 'closed-needs-model';
  return null;
}
