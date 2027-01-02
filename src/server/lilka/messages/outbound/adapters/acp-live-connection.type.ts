import type { Interface as ReadlineInterface } from 'node:readline';
import type { AcpBoundedReader } from '@/server/lilka/messages/domain/services/acp-bounded-reader';
import type { CustomToolResolution } from '@/server/lilka/tools/domain/types/tool.types';
import type { EvalSandboxPolicy, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { AcpDiagnosticSnapshot } from './acp-diagnostic-buffer';
import type { AcpMcpObservabilityBridge } from './acp-mcp-observability-bridge';
import type { AcpOrchestrationBridge } from './acp-orchestration-bridge';
import type { AcpProcess } from './acp-process-manager.adapter';
import type { AcpStructuredPublicationBridge } from './acp-structured-publication.bridge';
import type { AcpToolInputTracker } from './acp-tool-input-tracker';
import type { AcpClientCapabilities, AcpDiscoveryResult } from './acp-types';
import type { AcpWorkspaceBridge } from './acp-workspace-bridge';

type JsonRpcRequest = {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: Record<string, unknown>;
};

type JsonRpcMessage = {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: unknown;
};

type AcpTerminalExitStatus = { exitCode: number | null; signal: string | null };

export type AcpTerminalHandle = {
  child: import('node:child_process').ChildProcess;
  output: string[];
  truncated: boolean;
  exitStatus: AcpTerminalExitStatus | null;
  outputByteLimit: number;
};

export type AcpIncomingRequestContext = {
  nativePermissionPolicy?: 'deny';
  evalSandbox?: EvalSandboxPolicy;
  clientCapabilities: AcpClientCapabilities;
  workspaceCwd?: string;
  sessionId?: string;
  projectId?: string;
  agentId?: string;
  conversationId?: string;
  generationRunId?: string;
  abortSignal?: AbortSignal;
  terminals: Map<string, AcpTerminalHandle>;
  toolAfterPlan?: import('@/server/shared/hooks/tool-after-plan').ResolvedToolAfterPlan;
  toolInputTracker?: AcpToolInputTracker;
  enqueueToolInput?: (chunk: MessageStreamChunk | null) => void;
};

/** Live JSON-RPC transport to an external ACP process, kept open for warm sessions. */
export type AcpLiveConnection = {
  isolatedAgentMode?: string;
  acpProcess: AcpProcess;
  rl: ReadlineInterface | AcpBoundedReader;
  iterator: AsyncIterator<string>;
  sessionId: string;
  requestId: { current: number };
  terminals: Map<string, AcpTerminalHandle>;
  requestContext: AcpIncomingRequestContext;
  orchestrationBridge: AcpOrchestrationBridge | null;
  workspaceBridge: AcpWorkspaceBridge | null;
  publicationBridge?: AcpStructuredPublicationBridge | null;
  customToolResolutions?: CustomToolResolution[];
  mcpObservabilityBridges: AcpMcpObservabilityBridge[];
  pendingToolInputChunks: MessageStreamChunk[];
  stderrOutput: string;
  takeStderrDiagnostics?: () => AcpDiagnosticSnapshot | null;
  /** MCP server names registered for this session via session/new. */
  mcpServerNames: string[];
  discovery: AcpDiscoveryResult;
  /** True after this session has received its Lilka-owned instructions/history seed. */
  contextSeeded: boolean;
  /** Digest of the instructions seeded into this session; never contains private context text. */
  contextInstructionFingerprint?: string;
  /** Most recent context usage published by this exact ACP session. */
  lastContextUsage: { usedTokens: number; contextWindow: number } | null;
  writeRequest: (method: string, params: Record<string, unknown>) => JsonRpcRequest;
  writeNotification: (method: string, params: Record<string, unknown>) => void;
  writeResult: (id: number | string, result: unknown) => void;
  writeMethodNotFound: (id: number | string, method?: string) => void;
  handleClientRequest: (message: JsonRpcMessage) => Promise<void>;
};

export type JsonRpcMessageType = JsonRpcMessage;
export type JsonRpcRequestType = JsonRpcRequest;
