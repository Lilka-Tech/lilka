import type { CapabilityModelSlot } from '@/shared/models/capability-defaults.schema';
import type { ModelPipelineTask } from '@/shared/models/model-pipeline-tasks';
import type { ToolParametersSchema } from './tool.types';

export type CapabilityCatalogKind = 'tool' | 'instruction' | 'discovery-proxy' | 'mcp-tool';
export type CapabilityCatalogOrigin =
  | 'registry'
  | 'agency-runtime'
  | 'skill-runtime'
  | 'discovery-runtime'
  | 'subagent-runtime'
  | 'mcp'
  | 'execution-runtime'
  | 'project-tool'
  | 'advisor'
  | 'acp';
export type CapabilityCatalogScope = 'agent' | 'project-workspace' | 'agency-task' | 'subagency' | 'skill' | 'mcp' | 'subagent' | 'system';
export type CapabilityAvailability = 'available' | 'conditional' | 'unavailable' | 'dynamic' | 'error';

export type CapabilityCatalogItem = {
  key: string;
  kind: CapabilityCatalogKind;
  name: string;
  ref?: string;
  runtimeName?: string;
  packRef?: string;
  description: string;
  parametersSchema?: ToolParametersSchema;
  group: { key: string; name: string; icon?: string };
  origin: CapabilityCatalogOrigin;
  owner: { type: string; id?: string; name?: string };
  scopes: CapabilityCatalogScope[];
  selectable: boolean;
  selected: boolean;
  automatic: boolean;
  availability: CapabilityAvailability;
  effective: boolean;
  reasonCode: string;
  reason: string;
  effectiveWhen?: string;
  permission?: { kind: 'tool' | 'skill' | 'mcp' | 'advisor'; id: string };
  protocolEffect?: 'native-tool' | 'fs' | 'terminal' | 'mcp' | 'ignored';
  dynamicState?: 'not-requested' | 'cached' | 'connected' | 'disconnected' | 'failed';
  revision?: { version: string | null; digest: string | null; status: string };
  modelRequirement?: {
    slot: CapabilityModelSlot;
    pipelineTasks: ModelPipelineTask[];
    status: 'ready' | 'fallback_active_model' | 'unconfigured';
    resolvedModelLabel?: string;
  };
};
