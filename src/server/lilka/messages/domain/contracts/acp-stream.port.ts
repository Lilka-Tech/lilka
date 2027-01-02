import type { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import type { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { MessageEntity } from '../entities/message.entity';
import type { JournalTranscriptRetention } from '../services/journal-transcript-retention';
import type { SubagentExecutionContext } from './subagent-executor.contract';

// --- ACP types ---

export type AcpConfigOptionValue = {
  value: string;
  name: string;
  description?: string | null;
};

export type AcpConfigOption = {
  id: string;
  name: string;
  description?: string | null;
  category?: string | null;
  type: 'select' | 'boolean';
  currentValue?: string | boolean | null;
  options?: AcpConfigOptionValue[];
};

export type AcpSessionMode = {
  id: string;
  name: string;
  description?: string | null;
};

export type AcpSessionModeState = {
  currentModeId: string | null;
  availableModes: AcpSessionMode[];
};

export type AcpAvailableCommand = {
  name: string;
  description: string;
  inputHint?: string | null;
};

export type AcpDiscoveryResult = {
  ok: boolean;
  error?: string | null;
  agentCapabilities?: Record<string, unknown> | null;
  configOptions: AcpConfigOption[];
  modes: AcpSessionModeState | null;
  availableCommands: AcpAvailableCommand[];
};

export type AcpPermittedMcp = {
  name: string;
  transport: McpTransport;
  command?: string | null;
  args?: string[] | null;
  url?: string | null;
  envData?: Record<string, string> | null;
};

export type AcpClientCapabilities = {
  fs?: { readTextFile?: boolean; writeTextFile?: boolean };
  terminal?: boolean;
  elicitation?: { form?: Record<string, never> };
  _meta?: { parameterizedModelPicker?: boolean };
};

/** Opaque handle to a live ACP connection. Implementations define the internal structure. */
export type AcpLiveConnectionHandle = unknown;

export type OpenAcpConnectionParams = {
  stationHarness?: import('@/server/shared/types/agency.type').StationHarness;
  readinessProbe?: boolean;
  acpCommand?: string | null;
  acpArgs?: string | null;
  acpEnv?: string | null;
  workspaceCwd?: string;
  projectId?: string;
  toolAfterPlan?: import('@/server/shared/hooks/tool-after-plan').ResolvedToolAfterPlan;
  sessionId?: string;
  autoApprove?: boolean;
  modeId?: string | null;
  permittedMcps?: AcpPermittedMcp[];
  agent?: AgentEntity;
  skills?: SkillWithFiles[];
  abortSignal?: AbortSignal;
  orchestration?: unknown;
  subagentExecutionContext?: SubagentExecutionContext;
};

export type AcpGenerateStreamParams = {
  stationHarness?: import('@/server/shared/types/agency.type').StationHarness;
  transcriptRetention?: JournalTranscriptRetention;
  resolveJournalTranscript?: () => Promise<import('@/server/shared/types/message-generation.type').StoredStreamPart[]>;
  readinessProbe?: boolean;
  nativePermissionPolicy?: 'deny';
  isolatedEvaluation?: boolean;
  structuredPublication?: {
    name: string;
    inputSchema: Record<string, unknown>;
    publish: (value: unknown) => Promise<void> | void;
    reject?: (error: string) => void;
  };

  memoryPrincipal?: string | null;
  agent: AgentEntity;
  engine?: { kind: 'acp' | 'model'; id: string };
  traceId?: string;
  modelCallId?: string;
  history: MessageEntity[];
  userPrompt: string;
  images?: Array<{ data: string; mimeType: string }>;
  workspaceCwd?: string;
  projectId?: string;
  abortSignal?: AbortSignal;
  skills?: SkillWithFiles[];
  suppliedSkillIds?: readonly string[];
  permissions?: ToolCallPermissionEntity[];
  permittedMcps?: AcpPermittedMcp[];
  agencyContext?: string;
  memoryContext?: MemoryContextBundle;
  knowledgeContext?: string;
  taskMissionContext?: string;
  conversationContext?: string;
  sessionContext?: string;
  conversationId?: string;
  autoApprove?: boolean;
  modeId?: string | null;
  acpConnectionOverride?: AcpLiveConnectionHandle;
  orchestration?: unknown;
  memoryContextInjection?: string;
  configOverrides?: Record<string, string | boolean>;
  connection?: AcpLiveConnectionHandle;
  keepAlive?: boolean;
  contextWindowCapTokens?: number | null;
  generationRunId?: string;
  taskId?: string;
  stepId?: string | null;
  onContextReady?: (context: Record<string, unknown>) => Promise<void> | void;
  acpCommand?: string | null;
  acpArgs?: string | null;
  acpEnv?: string | null;
  input?: string;
  subagentExecutionContext?: SubagentExecutionContext;
};

/**
 * Port for ACP stream operations. Concrete adapters live in outbound.
 */
export abstract class AcpStreamPort {
  abstract discoverOptions(params: {
    acpCommand: string;
    acpArgs?: string | null;
    acpEnv?: string | null;
    authenticationTimeoutMs?: number;
    allowAuthentication?: boolean;
    abortSignal?: AbortSignal;
  }): Promise<AcpDiscoveryResult>;
  abstract openConnection(params: OpenAcpConnectionParams): Promise<AcpLiveConnectionHandle>;
  abstract closeConnection(connection: AcpLiveConnectionHandle, options?: { closeSession?: boolean; killProcess?: boolean }): Promise<void>;
  abstract toDiscoveryResult(connection: AcpLiveConnectionHandle): AcpDiscoveryResult;
  abstract applyConfigOptionOnConnection(
    connection: AcpLiveConnectionHandle,
    change: {
      optionId: string;
      value: string | boolean;
      kind: 'config' | 'mode';
    },
  ): Promise<AcpDiscoveryResult>;
  abstract generateStream(params: AcpGenerateStreamParams): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult | undefined, unknown>;
}
