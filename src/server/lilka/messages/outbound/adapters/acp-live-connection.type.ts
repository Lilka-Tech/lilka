import type { Interface as ReadlineInterface } from 'node:readline';
import type { AcpOrchestrationBridge } from './acp-orchestration-bridge';
import type { AcpProcess } from './acp-process-manager.adapter';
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
  id?: number;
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
  clientCapabilities: AcpClientCapabilities;
  workspaceCwd?: string;
  sessionId?: string;
  terminals: Map<string, AcpTerminalHandle>;
  tigGitContext?: { turnId: string; scopeId: string; repositoryId: string; userInstruction: string };
  useRtk?: boolean;
};

/** Live JSON-RPC transport to an external ACP process, kept open for warm sessions. */
export type AcpLiveConnection = {
  acpProcess: AcpProcess;
  rl: ReadlineInterface;
  iterator: AsyncIterator<string>;
  sessionId: string;
  requestId: { current: number };
  terminals: Map<string, AcpTerminalHandle>;
  requestContext: AcpIncomingRequestContext;
  orchestrationBridge: AcpOrchestrationBridge | null;
  workspaceBridge: AcpWorkspaceBridge | null;
  stderrOutput: string;
  discovery: AcpDiscoveryResult;
  writeRequest: (method: string, params: Record<string, unknown>) => JsonRpcRequest;
  handleClientRequest: (message: JsonRpcMessage) => Promise<void>;
};

export type JsonRpcMessageType = JsonRpcMessage;
export type JsonRpcRequestType = JsonRpcRequest;
