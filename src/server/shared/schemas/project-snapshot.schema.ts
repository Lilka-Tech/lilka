import { z } from 'zod';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

export const PROJECT_SNAPSHOT_VERSION = 2 as const;
export const PROJECT_SNAPSHOT_SCHEMA_VERSION = PROJECT_SNAPSHOT_VERSION;

export const ProjectSnapshotMetaSchema = z.object({
  name: z.string().min(1).max(100),
  icon: z.string().max(10).nullable().optional(),
  image: z.string().nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  visibility: z.enum(ProjectVisibility),
  linkedAgentRefs: z.array(z.string()),
  linkedAgencyRefs: z.array(z.string()),
  remoteVersion: z.number().int().nonnegative().optional(),
});

export const HarnessAgentSnapshotSchema = z.object({
  ref: z.string(),
  name: z.string(),
  description: z.string(),
  icon: z.string().nullable().optional(),
  image: z.string().nullable().optional(),
});

export const HarnessAgencySnapshotSchema = z.object({
  ref: z.string(),
  name: z.string(),
  description: z.string(),
  icon: z.string().nullable().optional(),
  image: z.string().nullable().optional(),
});

export const ProjectSnapshotHarnessSchema = z.object({
  agents: z.array(HarnessAgentSnapshotSchema),
  agencies: z.array(HarnessAgencySnapshotSchema),
});

export const MemorySnapshotEntrySchema = z.object({
  ref: z.string(),
  title: z.string(),
  content: z.string(),
  tags: z.array(z.string()).nullable().optional(),
  active: z.boolean(),
  source: z.string().nullable().optional(),
  updatedAt: z.string(),
});

export const MemoryScopeSettingSnapshotSchema = z.object({
  enabled: z.boolean(),
  maxContextEntries: z.number().int().positive(),
  config: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const ProjectSnapshotMemoriesSchema = z.object({
  entries: z.array(MemorySnapshotEntrySchema),
  scopeSetting: MemoryScopeSettingSnapshotSchema.nullable().optional(),
});

export const ConversationMessageSnapshotSchema = z.object({
  ref: z.string(),
  role: z.enum(MessageRole),
  content: z.union([z.string(), z.array(z.object({ type: z.string() }).passthrough())]),
  input: z.string().nullable().optional(),
  output: z.string().nullable().optional(),
  createdAt: z.string(),
});

export const ConversationSnapshotSchema = z.object({
  ref: z.string(),
  title: z.string(),
  kind: z.enum(ConversationKind),
  surface: z.enum(ConversationSurface),
  targetRef: z.string().nullable().optional(),
  targetName: z.string().nullable().optional(),
  pinned: z.boolean().optional(),
  updatedAt: z.string(),
  messages: z.array(ConversationMessageSnapshotSchema),
});

export const ProjectSnapshotConversationsSchema = z.object({
  items: z.array(ConversationSnapshotSchema),
});

export const ProjectSnapshotV1Schema = z.object({
  schemaVersion: z.literal(1),
  meta: ProjectSnapshotMetaSchema,
  harness: ProjectSnapshotHarnessSchema,
  memories: ProjectSnapshotMemoriesSchema,
  conversations: ProjectSnapshotConversationsSchema,
});

// --- V2 Resource Schemas ---

export const ProviderSnapshotSchema = z.object({
  ref: z.string(),
  name: z.string(),
  baseUrl: z.string(),
  authFieldNames: z.array(z.string()).default([]),
});

export const ModelSnapshotSchema = z.object({
  ref: z.string(),
  name: z.string(),
  providerRef: z.string(),
  supportsTools: z.boolean().default(true),
  supportsStreaming: z.boolean().default(true),
  contextWindow: z.number().nullable().optional(),
  inputModalities: z.array(z.string()).nullable().optional(),
  outputModalities: z.array(z.string()).nullable().optional(),
  openRouterId: z.string().nullable().optional(),
});

export const McpToolSnapshotSchema = z.object({
  name: z.string(),
  description: z.string(),
  parametersSchema: z.record(z.string(), z.unknown()).optional(),
});

export const McpSnapshotSchema = z.object({
  ref: z.string(),
  name: z.string(),
  transport: z.enum(McpTransport),
  command: z.string().nullable().optional(),
  args: z.array(z.string()).nullable().optional(),
  url: z.string().nullable().optional(),
  envKeys: z.array(z.string()).default([]),
  tools: z.array(McpToolSnapshotSchema).default([]),
});

export const SkillFileSnapshotSchema = z.object({
  path: z.string(),
  content: z.string(),
});

export const SkillSnapshotSchema = z.object({
  ref: z.string(),
  name: z.string(),
  description: z.string(),
  files: z.array(SkillFileSnapshotSchema).default([]),
});

export const AgentSnapshotV2Schema = z.object({
  ref: z.string(),
  name: z.string(),
  description: z.string(),
  icon: z.string().nullable().optional(),
  image: z.string().nullable().optional(),
  type: z.enum(AgentType).default(AgentType.INTERNAL),
  systemPrompt: z.string().nullable().optional(),
  acpCommand: z.string().nullable().optional(),
  acpArgs: z.string().nullable().optional(),
  acpEnv: z.string().nullable().optional(),
  toolUseMode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DIRECT),
  skillUseMode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DIRECT),
  mcpUseMode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DIRECT),
  modelRef: z.string().nullable().optional(),
  temperature: z.number().nullable().optional(),
  topP: z.number().nullable().optional(),
  presencePenalty: z.number().nullable().optional(),
  frequencyPenalty: z.number().nullable().optional(),
  reasoningEffort: z.number().nullable().optional(),
  toolPermissionRefs: z.array(z.string()).default([]),
  mcpRefs: z.array(z.string()).default([]),
  skillRefs: z.array(z.string()).default([]),
});

export const ProjectSnapshotV2Schema = z.object({
  schemaVersion: z.literal(2),
  meta: ProjectSnapshotMetaSchema,
  providers: z.array(ProviderSnapshotSchema).default([]),
  models: z.array(ModelSnapshotSchema).default([]),
  mcps: z.array(McpSnapshotSchema).default([]),
  skills: z.array(SkillSnapshotSchema).default([]),
  harness: z.object({
    agents: z.array(AgentSnapshotV2Schema),
    agencies: z.array(HarnessAgencySnapshotSchema),
  }),
  memories: ProjectSnapshotMemoriesSchema,
  conversations: ProjectSnapshotConversationsSchema,
});

export const ProjectSnapshotSchema = z.union([ProjectSnapshotV1Schema, ProjectSnapshotV2Schema]);
export const SharedProjectSnapshotV1Schema = ProjectSnapshotV1Schema;

export type ProjectSnapshotV1 = z.infer<typeof ProjectSnapshotV1Schema>;
export type ProjectSnapshotV2 = z.infer<typeof ProjectSnapshotV2Schema>;
export type ProjectSnapshot = z.infer<typeof ProjectSnapshotSchema>;
export type ProjectSnapshotMeta = z.infer<typeof ProjectSnapshotMetaSchema>;
export type ProjectSnapshotHarness = z.infer<typeof ProjectSnapshotHarnessSchema>;
export type ProjectSnapshotMemories = z.infer<typeof ProjectSnapshotMemoriesSchema>;
export type ProjectSnapshotConversations = z.infer<typeof ProjectSnapshotConversationsSchema>;

export const EMPTY_PROJECT_SNAPSHOT: ProjectSnapshotV2 = {
  schemaVersion: PROJECT_SNAPSHOT_VERSION,
  meta: {
    name: 'Untitled',
    icon: null,
    image: null,
  image: null,
    description: null,
    visibility: ProjectVisibility.PRIVATE,
    linkedAgentRefs: [],
    linkedAgencyRefs: [],
  },
  providers: [],
  models: [],
  mcps: [],
  skills: [],
  harness: {
    agents: [],
    agencies: [],
  },
  memories: {
    entries: [],
    scopeSetting: null,
  },
  conversations: {
    items: [],
  },
};
