import { z } from 'zod';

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
  description: z.string(),
  parametersSchema: z.record(z.string(), z.unknown()).optional(),
  group: z.object({ key: z.string(), name: z.string(), icon: z.string().optional() }),
  origin: z.enum(['registry', 'agency-runtime', 'skill-runtime', 'discovery-runtime', 'subagent-runtime', 'mcp', 'execution-runtime', 'acp']),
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
  permission: z.object({ kind: z.enum(['tool', 'skill', 'mcp']), id: z.string() }).optional(),
  protocolEffect: z.enum(['native-tool', 'fs', 'terminal', 'ignored']).optional(),
  dynamicState: z.enum(['not-requested', 'cached', 'connected', 'disconnected', 'failed']).optional(),
});

export const CapabilityCatalogResponseSchema = CapabilityCatalogItemSchema.array();
export type CapabilityCatalogResponse = z.infer<typeof CapabilityCatalogResponseSchema>;
