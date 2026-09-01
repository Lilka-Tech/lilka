import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/domain/services/workspace-tool-dispatcher.service';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';
import type { AssistantGenerationResult, MessageStreamChunk, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import type { MessageEntity } from '../../domain/entities/message.entity';
import { buildDirectSkillInstructionBlocks } from '../../domain/services/capability-context.formatter';
import { type InstructionBlock, memoryInstructionBlocks, renderInstructionBlock, snapshotInstructionBlocks } from '../../domain/services/instruction-context';
import { formatAssistantHistoryContent, formatAssistantHistoryReasoning } from '../../domain/services/message-history-context.service';
import type { AcpIncomingRequestContext, AcpLiveConnection, AcpTerminalHandle, JsonRpcMessageType } from './acp-live-connection.type';
import { AcpOrchestrationBridge, type AcpOrchestrationSession } from './acp-orchestration-bridge';
import { AcpProcessManager } from './acp-process-manager.adapter';
import { AcpSessionUpdateMapper } from './acp-session-update.mapper';
import { AcpWorkspaceBridge } from './acp-workspace-bridge';

type JsonRpcRequest = {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: Record<string, unknown>;
};

type JsonRpcMessage = JsonRpcMessageType;

export type { AcpClientCapabilities, AcpConfigOption, AcpConfigOptionValue, AcpDiscoveryResult, AcpSessionMode, AcpSessionModeState } from './acp-types';

import type { AcpClientCapabilities, AcpConfigOption, AcpConfigOptionValue, AcpDiscoveryResult, AcpSessionModeState } from './acp-types';

export type AcpPermittedMcp = {
  name: string;
  transport: McpTransport;
  command?: string | null;
  args?: string[] | null;
  url?: string | null;
  envData?: Record<string, string> | null;
};

type AcpMcpServerConfig =
  | { type: 'http'; name: string; url: string; headers: { name: string; value: string }[] }
  | { type: 'sse'; name: string; url: string; headers: { name: string; value: string }[] }
  | { type: 'stdio'; name: string; command: string; args: string[]; env: { name: string; value: string }[] };

type AcpTerminalExitStatus = { exitCode: number | null; signal: string | null };

type SandboxedCommand = { command: string; args: string[] };

const TERMINAL_METHODS = new Set(['terminal/create', 'terminal/output', 'terminal/wait_for_exit', 'terminal/kill', 'terminal/release']);
const ACP_DISCOVERY_TIMEOUT_MS = 45_000;

function escapeSandboxLiteral(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

/**
 * Native ACP terminals must inherit a filesystem policy, not only a validated
 * initial cwd. Otherwise `cd ..` or an absolute path escapes the project after
 * the process starts.
 */
export function createSandboxedTerminalCommand(command: string, args: string[], workspaceCwd: string): SandboxedCommand {
  const workspaceRoot = realpathSync(resolve(workspaceCwd));
  if (process.platform === 'darwin') {
    const quotedRoot = escapeSandboxLiteral(workspaceRoot);
    const quotedHome = escapeSandboxLiteral(realpathSync(homedir()));
    const deniedGitPaths = resolveGitMetadataPaths(workspaceRoot).map((path) => `(deny file-write* (subpath "${escapeSandboxLiteral(path)}"))`);
    const profile = [
      '(version 1)',
      '(allow default)',
      `(deny file-read-data (require-all (subpath "${quotedHome}") (require-not (subpath "${quotedRoot}")) (require-not (subpath "${quotedHome}/.nvm")) (require-not (subpath "${quotedHome}/.bun")) (require-not (subpath "${quotedHome}/.local/bin")) (require-not (subpath "${quotedHome}/Library")) (require-not (literal "${quotedHome}/.CFUserTextEncoding"))))`,
      `(deny file-read-data (require-all (subpath "/private/tmp") (require-not (subpath "${quotedRoot}"))))`,
      `(deny file-read-data (require-all (subpath "/private/var/folders") (require-not (subpath "${quotedRoot}"))))`,
      `(deny file-read-data (require-all (subpath "/Volumes") (require-not (subpath "${quotedRoot}"))))`,
      `(deny file-write* (require-not (subpath "${quotedRoot}")))`,
      ...deniedGitPaths,
    ].join(' ');
    return { command: '/usr/bin/sandbox-exec', args: ['-p', profile, command, ...args] };
  }
  throw new Error(`ACP native terminal sandbox is unavailable on ${process.platform}; terminal execution was blocked.`);
}

function resolveGitMetadataPaths(workspaceRoot: string): string[] {
  const dotGit = resolve(workspaceRoot, '.git');
  try {
    if (statSync(dotGit).isDirectory()) return [realpathSync(dotGit)];
    const pointer = readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+)\s*$/i)?.[1];
    if (!pointer) return [dotGit];
    const gitDir = realpathSync(resolve(workspaceRoot, pointer));
    try {
      const commonPointer = readFileSync(resolve(gitDir, 'commondir'), 'utf8').trim();
      return [dotGit, gitDir, realpathSync(resolve(gitDir, commonPointer))];
    } catch {
      return [dotGit, gitDir];
    }
  } catch {
    return [dotGit];
  }
}

export type OpenAcpConnectionParams = {
  agent: AgentEntity;
  workspaceCwd?: string;
  projectId?: string;
  useRtk?: boolean;
  abortSignal?: AbortSignal;
  skills?: SkillWithFiles[];
  permittedMcps?: AcpPermittedMcp[];
  orchestration?: AcpOrchestrationSession;
  acpCommand?: string | null;
  acpArgs?: string | null;
  acpEnv?: string | null;
};

@Injectable()
export class AcpStreamAdapter {
  constructor(
    private readonly processManager: AcpProcessManager,
    private readonly fileValidator: FileValidationService,
    private readonly workspaceDispatcher: WorkspaceToolDispatcher,
    private readonly workspaceCommandSafety: WorkspaceCommandSafetyService,
    @InjectPinoLogger(AcpStreamAdapter.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async *generateStream(params: {
    agent: AgentEntity;
    history: MessageEntity[];
    userPrompt: string;
    workspaceCwd?: string;
    projectId?: string;
    abortSignal?: AbortSignal;
    skills?: SkillWithFiles[];
    permittedMcps?: AcpPermittedMcp[];
    agencyContext?: string;
    memoryContext?: MemoryContextBundle;
    knowledgeContext?: string;
    conversationContext?: string;
    orchestration?: AcpOrchestrationSession;
    acpCommand?: string | null;
    acpArgs?: string | null;
    acpEnv?: string | null;
    connection?: AcpLiveConnection;
    keepAlive?: boolean;
    onContextReady?: (context: Record<string, unknown>) => Promise<void> | void;
  }): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const {
      agent,
      history,
      userPrompt,
      abortSignal,
      skills = [],
      agencyContext = '',
      memoryContext = {},
      knowledgeContext = '',
      conversationContext = '',
      orchestration,
      connection: existingConnection,
      keepAlive = false,
    } = params;
    const useRtk = await this.resolveProjectRtkPreference(params.projectId);

    const connection =
      existingConnection ??
      (await this.openConnection({
        agent,
        workspaceCwd: params.workspaceCwd,
        projectId: params.projectId,
        useRtk,
        abortSignal,
        skills,
        permittedMcps: params.permittedMcps ?? [],
        orchestration,
        acpCommand: params.acpCommand,
        acpArgs: params.acpArgs,
        acpEnv: params.acpEnv,
      }));
    connection.requestContext.useRtk = useRtk;

    const streamParts: StoredStreamPart[] = [];
    let accumulatedText = '';

    try {
      const promptPreamble = this.buildPromptPreamble(
        agent,
        skills,
        agencyContext,
        memoryContext,
        conversationContext,
        Boolean(connection.orchestrationBridge),
        useRtk,
      );
      const messagePrompt = this.buildPrompt(history, userPrompt, knowledgeContext);
      const promptText = `${promptPreamble}${messagePrompt}`;
      const serializedSkills = skills.map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        files: (skill.files ?? []).map((file) => ({ path: file.path })),
      }));
      const tools = params.permittedMcps ?? [];
      const instructionBlocks = this.buildInstructionBlocks(
        agent,
        skills,
        agencyContext,
        memoryContext,
        conversationContext,
        Boolean(connection.orchestrationBridge),
        useRtk,
      );
      await params.onContextReady?.({
        modelInput: {
          prompt: [{ type: 'text', text: promptText }],
          instructionContexts: snapshotInstructionBlocks(instructionBlocks),
        },
        requestMetadata: {
          model: {
            provider: agent.acpProvider?.name ?? agent.acpProvider?.command ?? agent.acpCommand ?? 'ACP',
            ...((params.acpCommand ?? agent.acpProvider?.command ?? agent.acpCommand)
              ? { command: params.acpCommand ?? agent.acpProvider?.command ?? agent.acpCommand }
              : {}),
          },
          providerEnvelope: {
            method: 'session/prompt',
            sessionId: connection.sessionId,
          },
          ...((params.workspaceCwd ?? connection.requestContext.workspaceCwd)
            ? { workspace: { cwd: params.workspaceCwd ?? connection.requestContext.workspaceCwd } }
            : {}),
          ...(serializedSkills.length ? { skills: serializedSkills } : {}),
          ...(tools.length ? { tools } : {}),
        },
      });
      const promptRequest = connection.writeRequest('session/prompt', {
        sessionId: connection.sessionId,
        prompt: [{ type: 'text', text: promptText }],
      });

      for await (const chunk of this.readPromptTurn(connection.iterator, promptRequest, connection.handleClientRequest)) {
        streamParts.push(chunk);
        if (chunk.type === 'text-delta') accumulatedText += chunk.text;
        yield chunk;
      }

      for (const intent of connection.orchestrationBridge?.drain() ?? []) {
        const toolCallId = `acp-orchestration-${randomUUID()}`;
        const callChunk: MessageStreamChunk = { type: 'tool-call', toolCallId, toolName: intent.toolName, input: intent.input };
        const resultChunk: MessageStreamChunk = {
          type: 'tool-result',
          toolCallId,
          toolName: intent.toolName,
          output: intent.result,
        };
        streamParts.push(callChunk, resultChunk);
        yield callChunk;
        yield resultChunk;
      }

      if (!keepAlive) {
        connection.writeRequest('session/close', { sessionId: connection.sessionId });
      }
      yield { type: 'finish', finishReason: 'stop' };
    } finally {
      this.cleanupTerminals(connection.terminals);
      if (!keepAlive) {
        await this.closeConnection(connection, { closeSession: false, killProcess: true });
      }
    }

    if (connection.stderrOutput.trim()) {
      this.logger.warn(`ACP stderr: ${connection.stderrOutput.trim()}`);
    }

    return {
      text: accumulatedText,
      streamParts,
      finishReason: 'stop',
    };
  }

  async openConnection(params: OpenAcpConnectionParams): Promise<AcpLiveConnection> {
    const { agent, workspaceCwd, abortSignal, permittedMcps = [], orchestration } = params;
    const useRtk = params.useRtk ?? (await this.resolveProjectRtkPreference(params.projectId));
    const acpProcess = this.processManager.spawn(agent, abortSignal, {
      command: params.acpCommand ?? undefined,
      args: params.acpArgs ?? undefined,
      env: params.acpEnv ?? undefined,
    });
    const rl = createInterface({ input: acpProcess.stdout as NodeJS.ReadableStream });
    const iterator = rl[Symbol.asyncIterator]();
    const requestId = { current: 0 };
    const stderrOutput = { value: '' };
    const terminals = new Map<string, AcpTerminalHandle>();
    const clientCapabilities = this.resolveClientCapabilities(agent.toolCallPermissions ?? [], { disableNativeTerminal: useRtk });
    const requestContext: AcpIncomingRequestContext = { clientCapabilities, workspaceCwd, terminals, useRtk };
    const orchestrationBridge = orchestration ? new AcpOrchestrationBridge(orchestration) : null;
    const workspaceBridge = this.createWorkspaceBridge(agent, clientCapabilities, useRtk);

    const writeRequest = (method: string, requestParams: Record<string, unknown>): JsonRpcRequest => {
      const request: JsonRpcRequest = {
        jsonrpc: '2.0',
        id: requestId.current++,
        method,
        params: requestParams,
      };
      acpProcess.stdin.write(`${JSON.stringify(request)}\n`);
      return request;
    };

    const writeError = (id: number, code: number, message: string) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
    };

    const writeMethodNotFound = (id: number, method?: string) => {
      writeError(id, -32601, `Lilka ACP client does not implement ${method ?? 'this method'}`);
    };

    const writeResult = (id: number, result: unknown) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
    };

    const handleClientRequest = (message: JsonRpcMessage) =>
      this.handleIncomingClientRequest(message, requestContext, writeResult, writeMethodNotFound, writeError);

    acpProcess.stderr.on('data', (chunk: Buffer) => {
      stderrOutput.value += chunk.toString();
    });

    const initializeRequest = writeRequest('initialize', {
      protocolVersion: 1,
      clientCapabilities,
      clientInfo: {
        name: 'lilka',
        title: 'Lilka',
        version: '0.0.0',
      },
    });
    await this.readUntilResponse(iterator, initializeRequest, handleClientRequest);

    const orchestrationMcp = orchestrationBridge ? await orchestrationBridge.open() : null;
    const workspaceMcp = workspaceBridge && workspaceBridge.toolCount > 0 ? await workspaceBridge.open() : null;
    const sessionRequest = writeRequest('session/new', {
      cwd: workspaceCwd || process.cwd(),
      mcpServers: [...this.buildMcpServers(permittedMcps), ...(orchestrationMcp ? [orchestrationMcp] : []), ...(workspaceMcp ? [workspaceMcp] : [])],
    });
    const sessionResult = await this.readUntilResponse(iterator, sessionRequest, handleClientRequest);
    const sessionId = this.extractSessionId(sessionResult);
    requestContext.sessionId = sessionId;

    await this.applySavedAcpOptions({
      sessionId,
      sessionResult,
      acpOptions: agent.acpOptions,
      writeRequest,
      readUntilResponse: (request) => this.readUntilResponse(iterator, request, handleClientRequest),
    });

    const discovery: AcpDiscoveryResult = { ok: true, error: null, ...this.parseDiscoveryOptions(sessionResult) };

    return {
      acpProcess,
      rl,
      iterator,
      sessionId,
      requestId,
      terminals,
      requestContext,
      orchestrationBridge,
      workspaceBridge,
      stderrOutput: stderrOutput.value,
      discovery,
      writeRequest,
      handleClientRequest,
    };
  }

  async closeConnection(connection: AcpLiveConnection, options: { closeSession?: boolean; killProcess?: boolean } = {}): Promise<void> {
    const closeSession = options.closeSession ?? true;
    const killProcess = options.killProcess ?? true;

    if (closeSession) {
      try {
        connection.writeRequest('session/close', { sessionId: connection.sessionId });
      } catch {
        /* process may already be gone */
      }
    }

    this.cleanupTerminals(connection.terminals);
    await connection.orchestrationBridge?.close();
    await connection.workspaceBridge?.close();
    connection.rl.close();
    if (killProcess) {
      connection.acpProcess.kill();
    }
  }

  toDiscoveryResult(connection: AcpLiveConnection): AcpDiscoveryResult {
    return connection.discovery;
  }

  private async readUntilResponse(
    iterator: AsyncIterator<string>,
    request: JsonRpcRequest,
    handleClientRequest: (message: JsonRpcMessage) => Promise<void>,
  ): Promise<unknown> {
    while (true) {
      const next = await iterator.next();
      if (next.done) throw new Error(`ACP process exited before ${request.method} completed`);
      const message = this.parseMessage(next.value);
      if (!message) continue;

      if (typeof message.id === 'number' && message.method) {
        await handleClientRequest(message);
        continue;
      }

      if (message.id === request.id) {
        if (message.error) throw new Error(`ACP ${request.method} failed: ${JSON.stringify(message.error)}`);
        return message.result;
      }
    }
  }

  private async *readPromptTurn(
    iterator: AsyncIterator<string>,
    request: JsonRpcRequest,
    handleClientRequest: (message: JsonRpcMessage) => Promise<void>,
  ): AsyncGenerator<MessageStreamChunk> {
    const sessionUpdateMapper = new AcpSessionUpdateMapper((value) => this.extractText(value));

    while (true) {
      const next = await iterator.next();
      if (next.done) throw new Error('ACP process exited before session/prompt completed');
      const message = this.parseMessage(next.value);
      if (!message) continue;

      if (typeof message.id === 'number' && message.method) {
        await handleClientRequest(message);
        continue;
      }

      if (message.method === 'session/update') {
        for (const chunk of sessionUpdateMapper.map(message.params?.update)) {
          yield chunk;
        }
        continue;
      }

      if (message.id === request.id) {
        if (message.error) throw new Error(`ACP session/prompt failed: ${JSON.stringify(message.error)}`);
        return;
      }
    }
  }

  /**
   * Dispatches JSON-RPC requests the external ACP agent sends back to Lilka
   * (fs/*, terminal/*, session/request_permission). Unknown methods, and
   * methods whose capability was not announced during `initialize`, fall back
   * to the pre-existing -32601 error response.
   */
  private async handleIncomingClientRequest(
    message: JsonRpcMessage,
    context: AcpIncomingRequestContext,
    writeResult: (id: number, result: unknown) => void,
    writeMethodNotFound: (id: number, method?: string) => void,
    writeError: (id: number, code: number, message: string) => void,
  ): Promise<void> {
    const id = message.id;
    const method = message.method;
    if (typeof id !== 'number' || !method) return;

    if (!this.isClientRequestSupported(method, context.clientCapabilities)) {
      writeMethodNotFound(id, method);
      return;
    }

    try {
      const result = await this.dispatchClientRequest(method, message.params, context);
      writeResult(id, result);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.warn(`ACP client request "${method}" failed: ${errorMessage}`);
      writeError(id, -32000, errorMessage);
    }
  }

  private isClientRequestSupported(method: string, capabilities: AcpClientCapabilities): boolean {
    if (method === 'session/request_permission') return true;
    if (method === 'fs/read_text_file') return Boolean(capabilities.fs?.readTextFile);
    if (method === 'fs/write_text_file') return Boolean(capabilities.fs?.writeTextFile);
    if (TERMINAL_METHODS.has(method)) return Boolean(capabilities.terminal);
    return false;
  }

  private async dispatchClientRequest(method: string, params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<unknown> {
    switch (method) {
      case 'fs/read_text_file':
        return this.handleReadTextFile(params, context);
      case 'fs/write_text_file':
        return this.handleWriteTextFile(params, context);
      case 'terminal/create':
        return this.handleCreateTerminal(params, context);
      case 'terminal/output':
        return this.handleTerminalOutput(params, context);
      case 'terminal/wait_for_exit':
        return this.handleWaitForTerminalExit(params, context);
      case 'terminal/kill':
        return this.handleKillTerminal(params, context);
      case 'terminal/release':
        return this.handleReleaseTerminal(params, context);
      case 'session/request_permission':
        return this.handleRequestPermission(params);
      default:
        throw new Error(`Unhandled ACP client request "${method}"`);
    }
  }

  // ----- fs/* handlers -----

  private async handleReadTextFile(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<{ content: string }> {
    const path = params?.path;
    if (typeof path !== 'string') throw new Error('fs/read_text_file requires an absolute "path" string');

    const validatedPath = await this.fileValidator.validatePath(path, context.workspaceCwd);
    const content = await readFile(validatedPath, 'utf-8');

    const line = typeof params?.line === 'number' ? params.line : null;
    const limit = typeof params?.limit === 'number' ? params.limit : null;
    if (line === null && limit === null) return { content };

    const lines = content.split('\n');
    const startIndex = line !== null ? Math.max(0, line - 1) : 0;
    const endIndex = limit !== null ? startIndex + limit : lines.length;
    return { content: lines.slice(startIndex, endIndex).join('\n') };
  }

  private async handleWriteTextFile(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<Record<string, never>> {
    const path = params?.path;
    const content = params?.content;
    if (typeof path !== 'string') throw new Error('fs/write_text_file requires an absolute "path" string');
    if (typeof content !== 'string') throw new Error('fs/write_text_file requires a "content" string');

    const validatedPath = await this.fileValidator.validateWritablePath(path, context.workspaceCwd);
    await mkdir(dirname(validatedPath), { recursive: true });
    await writeFile(validatedPath, content, 'utf-8');
    return {};
  }

  // ----- terminal/* handlers -----

  private async handleCreateTerminal(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<{ terminalId: string }> {
    const command = params?.command;
    if (typeof command !== 'string') throw new Error('terminal/create requires a "command" string');

    const args = Array.isArray(params?.args) ? params.args.filter((arg): arg is string => typeof arg === 'string') : [];
    this.workspaceCommandSafety.assertExecutableAllowed(command, args);
    const requestedCwd = typeof params?.cwd === 'string' ? params.cwd : context.workspaceCwd;
    if (!requestedCwd || !context.workspaceCwd) throw new Error('terminal/create requires a workspace cwd');
    const cwd = await this.fileValidator.validatePath(requestedCwd, context.workspaceCwd);
    const envEntries = Array.isArray(params?.env) ? (params.env as Array<{ name?: unknown; value?: unknown }>) : [];
    const sandboxTmp = resolve(context.workspaceCwd, '.lilka-tmp');
    await mkdir(sandboxTmp, { recursive: true });
    const env: NodeJS.ProcessEnv = {
      // biome-ignore lint/style/useNamingConvention: environment variable name
      HOME: context.workspaceCwd,
      // biome-ignore lint/style/useNamingConvention: environment variable name
      TMPDIR: sandboxTmp,
      // biome-ignore lint/style/useNamingConvention: environment variable name
      PATH: process.env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin',
      // biome-ignore lint/style/useNamingConvention: environment variable name
      LANG: process.env.LANG ?? 'en_US.UTF-8',
      // biome-ignore lint/style/useNamingConvention: environment variable name
      TERM: process.env.TERM ?? 'xterm-256color',
    };
    for (const entry of envEntries) {
      if (entry && typeof entry.name === 'string' && !['HOME', 'TMPDIR', 'PATH'].includes(entry.name)) env[entry.name] = String(entry.value ?? '');
    }
    const outputByteLimit = typeof params?.outputByteLimit === 'number' ? params.outputByteLimit : Number.POSITIVE_INFINITY;

    const executable = context.useRtk ? { command: 'rtk', args: [command, ...args] } : { command, args };
    const sandboxed = createSandboxedTerminalCommand(executable.command, executable.args, context.workspaceCwd);
    const child = spawn(sandboxed.command, sandboxed.args, { cwd, env, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const terminalId = randomUUID();
    const handle: AcpTerminalHandle = { child, output: [], truncated: false, exitStatus: null, outputByteLimit };

    const appendOutput = (chunk: Buffer) => {
      handle.output.push(chunk.toString('utf-8'));
      this.truncateTerminalOutput(handle);
    };
    child.stdout?.on('data', appendOutput);
    child.stderr?.on('data', appendOutput);
    child.on('exit', (code, signal) => {
      handle.exitStatus = { exitCode: code, signal: signal ?? null };
    });
    child.on('error', (err) => {
      this.logger.warn(`ACP terminal "${terminalId}" process error: ${err.message}`);
    });

    context.terminals.set(terminalId, handle);
    return { terminalId };
  }

  private handleTerminalOutput(
    params: Record<string, unknown> | undefined,
    context: AcpIncomingRequestContext,
  ): { output: string; truncated: boolean; exitStatus: AcpTerminalExitStatus | null } {
    const handle = this.getTerminal(params, context);
    return { output: handle.output.join(''), truncated: handle.truncated, exitStatus: handle.exitStatus };
  }

  private handleWaitForTerminalExit(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<AcpTerminalExitStatus> {
    const handle = this.getTerminal(params, context);
    if (handle.exitStatus) return Promise.resolve(handle.exitStatus);

    return new Promise((resolve) => {
      handle.child.once('exit', (code, signal) => {
        const exitStatus: AcpTerminalExitStatus = { exitCode: code, signal: signal ?? null };
        handle.exitStatus = exitStatus;
        resolve(exitStatus);
      });
    });
  }

  private handleKillTerminal(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Record<string, never> {
    const handle = this.getTerminal(params, context);
    if (!handle.child.killed) handle.child.kill('SIGTERM');
    return {};
  }

  private handleReleaseTerminal(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Record<string, never> {
    const terminalId = params?.terminalId;
    const handle = typeof terminalId === 'string' ? context.terminals.get(terminalId) : undefined;
    if (handle && !handle.child.killed) handle.child.kill('SIGTERM');
    if (typeof terminalId === 'string') context.terminals.delete(terminalId);
    return {};
  }

  private getTerminal(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): AcpTerminalHandle {
    const terminalId = params?.terminalId;
    const handle = typeof terminalId === 'string' ? context.terminals.get(terminalId) : undefined;
    if (!handle) throw new Error(`Unknown terminalId "${String(terminalId)}"`);
    return handle;
  }

  private async resolveProjectRtkPreference(projectId?: string): Promise<boolean> {
    if (!projectId || !this.moduleRef) return false;
    try {
      const projects = this.moduleRef.get(ProjectRepository, { strict: false });
      return (await projects.findById(projectId))?.useRtk ?? false;
    } catch {
      return false;
    }
  }

  /** Client truncates from the beginning of the output to stay within outputByteLimit, at a UTF-8 character boundary. */
  private truncateTerminalOutput(handle: AcpTerminalHandle): void {
    if (!Number.isFinite(handle.outputByteLimit)) return;

    const combined = handle.output.join('');
    const bytes = new TextEncoder().encode(combined);
    if (bytes.byteLength <= handle.outputByteLimit) return;

    handle.truncated = true;
    const sliceStart = bytes.byteLength - handle.outputByteLimit;
    handle.output = [new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(sliceStart))];
  }

  private cleanupTerminals(terminals: Map<string, AcpTerminalHandle>): void {
    for (const handle of terminals.values()) {
      if (!handle.child.killed) {
        try {
          handle.child.kill('SIGTERM');
        } catch (error) {
          this.logger.warn(`Failed to kill ACP terminal process: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    terminals.clear();
  }

  private handleRequestPermission(params: Record<string, unknown> | undefined): {
    outcome: { outcome: 'cancelled' } | { outcome: 'selected'; optionId: string };
  } {
    const options = Array.isArray(params?.options) ? (params.options as Array<{ optionId: string; name: string; kind: string }>) : [];
    const chosen = options.find((option) => option.kind === 'allow_once') ?? options.find((option) => option.kind === 'allow_always');

    if (!chosen) {
      this.logger.info(`ACP session/request_permission: no allow option available, auto-cancelling (options=${JSON.stringify(options)})`);
      return { outcome: { outcome: 'cancelled' } };
    }

    this.logger.info(`ACP session/request_permission: auto-selecting option "${chosen.optionId}" (kind=${chosen.kind}, name=${chosen.name})`);
    return { outcome: { outcome: 'selected', optionId: chosen.optionId } };
  }

  /**
   * Gates `fs`/`terminal` ACP client capabilities by the agent's Filesystem/Git/`run_shell`
   * TOOL permissions — the same permissions an internal agent would have. ACP does not support
   * direct function-calling, so other TOOL permissions the agent may hold are simply not
   * relevant to this capability negotiation (they aren't stripped or filtered anymore).
   */
  resolveClientCapabilities(toolPermissions: ToolCallPermissionEntity[], options: { disableNativeTerminal?: boolean } = {}): AcpClientCapabilities {
    const toolPerms = toolPermissions.filter((permission) => permission.kind === ToolCallPermissionKind.TOOL && permission.tool);
    const hasFilesystem = toolPerms.some((permission) => permission.tool?.group?.slug === 'filesystem');
    const hasTerminal = toolPerms.some((permission) => permission.tool?.group?.slug === 'git' || permission.tool?.name === 'run_shell');

    const capabilities: AcpClientCapabilities = {};
    if (hasFilesystem) capabilities.fs = { readTextFile: true, writeTextFile: true };
    if (hasTerminal && !options.disableNativeTerminal) capabilities.terminal = true;
    return capabilities;
  }

  /**
   * Creates an AcpWorkspaceBridge that exposes permitted workspace tools as an MCP server.
   * Returns null if the agent has no TOOL permissions (only MCP/SKILL permissions are not
   * relevant here since those go through their own channels).
   */
  private createWorkspaceBridge(agent: AgentEntity, capabilities: AcpClientCapabilities, useRtk = false): AcpWorkspaceBridge | null {
    const toolPermissions = agent.toolCallPermissions ?? [];
    const permittedToolNames = toolPermissions
      .filter((permission) => permission.kind === ToolCallPermissionKind.TOOL && permission.tool?.name)
      .map((permission) => permission.tool?.name)
      .filter((name): name is string => Boolean(name));

    if (permittedToolNames.length === 0) return null;

    return new AcpWorkspaceBridge(permittedToolNames, this.workspaceDispatcher, capabilities, useRtk);
  }

  private buildMcpServers(permittedMcps: AcpPermittedMcp[]): AcpMcpServerConfig[] {
    return permittedMcps.flatMap((mcp): AcpMcpServerConfig[] => {
      if (mcp.transport === McpTransport.STDIO) {
        if (!mcp.command) return [];
        return [
          {
            type: 'stdio',
            name: mcp.name,
            command: mcp.command,
            args: mcp.args ?? [],
            env: Object.entries(mcp.envData ?? {}).map(([name, value]) => ({ name, value })),
          },
        ];
      }
      if (mcp.transport === McpTransport.STREAMABLE_HTTP) {
        if (!mcp.url) return [];
        return [{ type: 'http', name: mcp.name, url: mcp.url, headers: [] }];
      }
      return [];
    });
  }

  private buildPromptPreamble(
    agent: AgentEntity,
    skills: SkillWithFiles[],
    agencyContext: string,
    memoryContext: MemoryContextBundle,
    conversationContext: string,
    hasOrchestrationMcp = false,
    useRtk = false,
  ): string {
    const blocks = this.buildInstructionBlocks(agent, skills, agencyContext, memoryContext, conversationContext, hasOrchestrationMcp, useRtk);
    if (blocks.length === 0) return '';
    return `${blocks.map(renderInstructionBlock).join('\n\n')}\n\n`;
  }

  private buildInstructionBlocks(
    agent: AgentEntity,
    skills: SkillWithFiles[],
    agencyContext: string,
    memoryContext: MemoryContextBundle,
    conversationContext: string,
    hasOrchestrationMcp = false,
    useRtk = false,
  ): InstructionBlock[] {
    const operational = [
      agencyContext.trim(),
      hasOrchestrationMcp
        ? 'Agency orchestration\nUse the lilka-orchestration MCP tools to hand off work. Lilka validates every route; do not encode a handoff only as prose.'
        : '',
      useRtk
        ? 'Workspace tool policy\nNever use the ACP native terminal capability. For every shell command, use run_shell from the lilka-workspace MCP server. Use the other lilka-workspace MCP tools for workspace operations whenever available. This rule is mandatory because Lilka applies the project RTK output filter and security controls through that bridge.'
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const skillBlocks =
      skills.length > 0 && agent.skillUseMode === AgentCapabilityMode.DIRECT
        ? buildDirectSkillInstructionBlocks(skills).map((block) => ({ ...block, source: block.source as InstructionBlock['source'] }))
        : [];
    return [
      ...(agent.systemPrompt?.trim() ? [{ source: 'agent' as const, content: agent.systemPrompt.trim() }] : []),
      ...(operational ? [{ source: 'operational' as const, content: operational }] : []),
      ...skillBlocks,
      ...memoryInstructionBlocks(memoryContext),
      ...(conversationContext.trim() ? [{ source: 'conversation' as const, content: conversationContext.trim() }] : []),
    ];
  }

  /**
   * Applies the agent's saved `acpOptions` (chosen on the agent edit screen, see
   * `discoverOptions` below) to the session that was just created. The ACP protocol's
   * `session/new` request has no field for initial config/mode — options are only known once
   * the response comes back, and are applied afterwards via `session/set_config_option`
   * (protocol v1 "Session Config Options") and, for ACPs that only expose the older `modes`
   * surface, `session/set_mode`. There is no `session/set_model` method in the protocol: when an
   * ACP exposes a model choice, it does so as a `configOption` with `category: "model"`, applied
   * the same way as any other config option.
   */
  private async applySavedAcpOptions(params: {
    sessionId: string;
    sessionResult: unknown;
    acpOptions?: Record<string, unknown> | null;
    writeRequest: (method: string, params: Record<string, unknown>) => JsonRpcRequest;
    readUntilResponse: (request: JsonRpcRequest) => Promise<unknown>;
  }): Promise<void> {
    const { sessionId, sessionResult, acpOptions, writeRequest, readUntilResponse } = params;
    if (!acpOptions || Object.keys(acpOptions).length === 0) return;

    const configOptions = this.parseConfigOptions(sessionResult);
    for (const option of configOptions) {
      const savedValue = acpOptions[option.id];
      if (savedValue === undefined || savedValue === null || savedValue === option.currentValue) continue;
      try {
        const request = writeRequest('session/set_config_option', this.buildSetConfigOptionParams(sessionId, option, savedValue));
        await readUntilResponse(request);
      } catch (error) {
        this.logger.warn(`ACP session/set_config_option("${option.id}") failed: ${this.errorMessage(error)}`);
      }
    }

    const modes = this.hasConfigModeOption(configOptions) ? null : this.parseSessionModes(sessionResult);
    const savedModeId = acpOptions.mode;
    if (modes && typeof savedModeId === 'string' && savedModeId !== modes.currentModeId && modes.availableModes.some((mode) => mode.id === savedModeId)) {
      try {
        const request = writeRequest('session/set_mode', { sessionId, modeId: savedModeId });
        await readUntilResponse(request);
      } catch (error) {
        this.logger.warn(`ACP session/set_mode("${savedModeId}") failed: ${this.errorMessage(error)}`);
      }
    }
  }

  /**
   * Discovers the ACP's own dynamic options (mode, model, or anything else it exposes) by
   * performing the `initialize` + `session/new` handshake without sending any real prompt, then
   * immediately closing the session and killing the process. Used by the agent edit screen (via
   * `AcpRouter.discoverOptions`) to populate dynamic dropdowns — never called from the
   * chat/use surface.
   */
  async discoverOptions(params: { acpCommand: string; acpArgs?: string | null; acpEnv?: string | null }): Promise<AcpDiscoveryResult> {
    const pseudoAgent = {
      id: 'acp-options-discovery',
      acpCommand: params.acpCommand,
      acpArgs: params.acpArgs ?? null,
      acpEnv: params.acpEnv ?? null,
    } as AgentEntity;

    let acpProcess: ReturnType<AcpProcessManager['spawn']>;
    try {
      acpProcess = this.processManager.spawn(pseudoAgent);
    } catch (error) {
      return { ok: false, error: this.errorMessage(error), configOptions: [], modes: null };
    }

    const rl = createInterface({ input: acpProcess.stdout as NodeJS.ReadableStream });
    const iterator = rl[Symbol.asyncIterator]();
    let requestId = 0;
    let stderrOutput = '';
    acpProcess.stderr.on('data', (chunk: Buffer) => {
      stderrOutput += chunk.toString();
    });

    const writeRequest = (method: string, requestParams: Record<string, unknown>): JsonRpcRequest => {
      const request: JsonRpcRequest = { jsonrpc: '2.0', id: requestId++, method, params: requestParams };
      acpProcess.stdin.write(`${JSON.stringify(request)}\n`);
      return request;
    };
    const writeResult = (id: number, result: unknown) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
    };
    const writeMethodNotFound = (id: number, method?: string) => {
      acpProcess.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: `Lilka ACP client does not implement ${method ?? 'this method'}` } })}\n`,
      );
    };
    const writeError = (id: number, code: number, message: string) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
    };
    const discoveryContext: AcpIncomingRequestContext = { clientCapabilities: {}, terminals: new Map() };
    const handleClientRequest = (message: JsonRpcMessage) =>
      this.handleIncomingClientRequest(message, discoveryContext, writeResult, writeMethodNotFound, writeError);

    try {
      const initializeRequest = writeRequest('initialize', {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: 'lilka', title: 'Lilka', version: '0.0.0' },
      });
      const initializeResult = await this.readWithTimeout(iterator, initializeRequest, handleClientRequest);

      const sessionRequest = writeRequest('session/new', { cwd: process.cwd(), mcpServers: [] });
      const sessionResult = await this.readWithTimeout(iterator, sessionRequest, handleClientRequest);
      const sessionId = this.extractSessionId(sessionResult);

      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: requestId++, method: 'session/close', params: { sessionId } })}\n`);

      return {
        ok: true,
        error: null,
        agentCapabilities: this.asRecord(this.asRecord(initializeResult)?.agentCapabilities),
        ...this.parseDiscoveryOptions(sessionResult),
      };
    } catch (error) {
      const message = this.errorMessage(error);
      return {
        ok: false,
        error: stderrOutput.trim() ? `${message} (stderr: ${stderrOutput.trim()})` : message,
        configOptions: [],
        modes: null,
      };
    } finally {
      rl.close();
      acpProcess.kill();
    }
  }

  private async readWithTimeout(
    iterator: AsyncIterator<string>,
    request: JsonRpcRequest,
    handleClientRequest: (message: JsonRpcMessage) => Promise<void>,
  ): Promise<unknown> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.readUntilResponse(iterator, request, handleClientRequest),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error(`ACP ${request.method} timed out after ${ACP_DISCOVERY_TIMEOUT_MS / 1000}s`)), ACP_DISCOVERY_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }

  private parseConfigOptions(sessionResult: unknown): AcpConfigOption[] {
    const raw = this.asRecord(sessionResult)?.configOptions;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item) => this.parseConfigOption(item));
  }

  private buildSetConfigOptionParams(sessionId: string, option: AcpConfigOption, value: unknown): Record<string, unknown> {
    return {
      sessionId,
      configId: option.id,
      type: option.type === 'boolean' ? 'boolean' : 'id',
      value,
    };
  }

  private parseConfigOption(item: unknown): AcpConfigOption[] {
    const record = this.asRecord(item);
    const id = typeof record?.id === 'string' ? record.id : typeof record?.configId === 'string' ? record.configId : null;
    if (!record || !id) return [];

    const type: AcpConfigOption['type'] = record.type === 'boolean' ? 'boolean' : 'select';
    const options = type === 'select' ? this.parseConfigOptionValues(record.options) : undefined;

    return [
      {
        id,
        name: typeof record.name === 'string' ? record.name : id,
        description: typeof record.description === 'string' ? record.description : null,
        category: typeof record.category === 'string' ? record.category : null,
        type,
        currentValue: type === 'boolean' ? Boolean(record.currentValue) : typeof record.currentValue === 'string' ? record.currentValue : null,
        options,
      },
    ];
  }

  private parseConfigOptionValues(raw: unknown): AcpConfigOptionValue[] {
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item) => {
      const record = this.asRecord(item);
      const value = typeof record?.value === 'string' ? record.value : null;
      if (!record || !value) return [];
      return [
        { value, name: typeof record.name === 'string' ? record.name : value, description: typeof record.description === 'string' ? record.description : null },
      ];
    });
  }

  private parseSessionModes(sessionResult: unknown): AcpSessionModeState | null {
    const modes = this.asRecord(this.asRecord(sessionResult)?.modes);
    if (!modes || !Array.isArray(modes.availableModes)) return null;

    const availableModes = modes.availableModes.flatMap((item) => {
      const record = this.asRecord(item);
      const id = typeof record?.id === 'string' ? record.id : null;
      if (!record || !id) return [];
      return [
        { id, name: typeof record.name === 'string' ? record.name : id, description: typeof record.description === 'string' ? record.description : null },
      ];
    });
    if (availableModes.length === 0) return null;

    return { currentModeId: typeof modes.currentModeId === 'string' ? modes.currentModeId : null, availableModes };
  }

  private parseDiscoveryOptions(sessionResult: unknown): Pick<AcpDiscoveryResult, 'configOptions' | 'modes'> {
    const configOptions = this.parseConfigOptions(sessionResult);
    return {
      configOptions,
      // ACPs such as Cursor expose their Agent/Plan/Ask choice through both the
      // current config-options surface and the legacy modes surface. Prefer the
      // current representation so clients render and apply the choice once.
      modes: this.hasConfigModeOption(configOptions) ? null : this.parseSessionModes(sessionResult),
    };
  }

  private hasConfigModeOption(configOptions: AcpConfigOption[]): boolean {
    return configOptions.some((option) => {
      const identifiers = [option.id, option.name, option.category].filter((value): value is string => typeof value === 'string');
      return identifiers.some((value) => value.trim().toLowerCase() === 'mode');
    });
  }

  private asRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private parseMessage(line: string): JsonRpcMessage | null {
    if (!line.trim()) return null;
    try {
      return JSON.parse(line) as JsonRpcMessage;
    } catch {
      this.logger.debug(`ACP stdout non-JSON line ignored: ${line.slice(0, 200)}`);
      return null;
    }
  }

  private extractSessionId(result: unknown): string {
    if (result && typeof result === 'object' && 'sessionId' in result && typeof result.sessionId === 'string') {
      return result.sessionId;
    }
    throw new Error(`ACP session/new response did not include sessionId: ${JSON.stringify(result)}`);
  }

  private extractText(value: unknown): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map((item) => this.extractText(item)).join('');
    if (typeof value !== 'object') return '';
    const record = value as Record<string, unknown>;
    if (typeof record.text === 'string') return record.text;
    if ('content' in record) return this.extractText(record.content);
    return '';
  }

  private buildPrompt(history: MessageEntity[], userPrompt: string, knowledgeContext = ''): string {
    return this.toContextMessages(history, userPrompt, knowledgeContext)
      .map((message) =>
        [message.reasoning ? `${message.role} reasoning: ${message.reasoning}` : '', `${message.role}: ${message.content}`].filter(Boolean).join('\n'),
      )
      .join('\n\n');
  }

  private toContextMessages(history: MessageEntity[], userPrompt: string, knowledgeContext = ''): Array<{ role: string; content: string; reasoning?: string }> {
    const messages = history.flatMap((message) => {
      const role = message.role === MessageRole.TOOL ? MessageRole.ASSISTANT : message.role;
      const content =
        role === MessageRole.ASSISTANT ? formatAssistantHistoryContent(message) : (message.input?.trim() ?? this.extractText(message.content).trim());
      if (!content) return [];
      const reasoning = role === MessageRole.ASSISTANT ? formatAssistantHistoryReasoning(message) : '';
      return [{ role, content, ...(reasoning ? { reasoning } : {}) }];
    });
    messages.push({ role: MessageRole.USER, content: [knowledgeContext.trim(), userPrompt].filter(Boolean).join('\n\n') });
    return messages;
  }
}
