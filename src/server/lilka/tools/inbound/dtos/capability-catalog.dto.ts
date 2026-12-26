import { z } from 'zod';
import { CAPABILITY_MODEL_SLOTS } from '@/shared/models/capability-defaults.schema';
import { MODEL_PIPELINE_TASKS } from '@/shared/models/model-pipeline-tasks';

export const QueryCapabilityCatalogInput = z.object({
  agentId: z.uuid(),
  projectId: z.uuid().optional(),
  currentDepth: z.number().int().min(0).optional(),
  maxDepth: z.number().int().min(1).optional(),
  subagentRole: z.enum(['team-leader', 'worker']).optional(),
  agencyExecutionPreview: z.enum(['handoff', 'task_terminal', 'subagency_terminal', 'parallel_branch']).optional(),
});

export const CapabilityCatalogItemSchema = z.object({
  key: z.string().min(1),
  kind: z.enum(['tool', 'instruction', 'discovery-proxy', 'mcp-tool']),
  name: z.string().min(1),
  ref: z.string().optional(),
  runtimeName: z.string().optional(),
  packRef: z.string().optional(),
  description: z.string(),
  parametersSchema: z.record(z.string(), z.unknown()).optional(),
  group: z.object({ key: z.string(), name: z.string(), icon: z.string().optional() }),
  origin: z.enum([
    'registry',
    'agency-runtime',
    'skill-runtime',
    'discovery-runtime',
    'subagent-runtime',
    'mcp',
    'execution-runtime',
    'project-tool',
    'advisor',
    'acp',
  ]),
  owner: z.object({ type: z.string(), id: z.string().optional(), name: z.string().optional() }),
  scopes: z.array(z.enum(['agent', 'project-workspace', 'agency-task', 'subagency', 'skill', 'mcp', 'subagent', 'system'])),
  selectable: z.boolean(),
  selected: z.boolean(),
  automatic: z.boolean(),
  availability: z.enum(['available', 'conditional', 'unavailable', 'dynamic', 'error']),
  effective: z.boolean(),
  reasonCode: z.string(),
  reason: z.string(),
  effectiveWhen: z.string().optional(),
  permission: z.object({ kind: z.enum(['tool', 'skill', 'mcp', 'advisor']), id: z.string() }).optional(),
  protocolEffect: z.enum(['native-tool', 'fs', 'terminal', 'mcp', 'ignored']).optional(),
  dynamicState: z.enum(['not-requested', 'cached', 'connected', 'disconnected', 'failed']).optional(),
  revision: z.object({ version: z.string().nullable(), digest: z.string().nullable(), status: z.string() }).optional(),
  modelRequirement: z
    .object({
      slot: z.enum(CAPABILITY_MODEL_SLOTS),
      pipelineTasks: z.array(z.enum(MODEL_PIPELINE_TASKS)),
      status: z.enum(['ready', 'fallback_active_model', 'unconfigured']),
      resolvedModelLabel: z.string().optional(),
    })
    .optional(),
});

export const CapabilityCatalogResponseSchema = CapabilityCatalogItemSchema.array();
export type CapabilityCatalogResponse = z.infer<typeof CapabilityCatalogResponseSchema>;
