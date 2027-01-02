import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import Ajv from 'ajv';
import type { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import type { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import type { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { type ToolDefinition, WORKSPACE_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';
import { toMcpToolContentBlocks } from '@/server/shared/helpers/multimodal-tool-output.helper';
import { toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';
import { yieldToEventLoop } from '@/server/shared/helpers/yield-event-loop.helper';
import type { ResolvedToolAfterPlan } from '@/server/shared/hooks/tool-after-plan';
import type { AttachedSkillMetadata, DomainToolSet } from '@/server/shared/types/message-generation.type';
import { listenOwnedLoopback } from '@/shared/helpers/owned-loopback-endpoints';
import { resolveAcpMcpScript } from './acp-mcp-script-path';
import type { AcpClientCapabilities } from './acp-types';

export type AcpWorkspaceMcpConfig = {
  type: 'stdio';
  name: 'lilka-workspace';
  command: string;
  args: string[];
  env: Array<{ name: string; value: string }>;
};

type AcpWorkspaceExecutionContext = {
  taskId?: string;
  conversationId?: string;
  memoryPrincipal?: string | null;
  generationRunId?: string;
  abortSignal?: AbortSignal;
};

type WorkspaceToolSchema = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

/**
 * Groups whose tools are already covered by native ACP protocol capabilities
 * and should be excluded from the workspace MCP to avoid duplication.
 */
const TERMINAL_COVERED_TOOL_NAMES = new Set(['run_shell']);

/**
 * Per-ACP-session bridge that exposes Lilka workspace tools as an MCP server.
 * The external ACP only sees a standard MCP server (`lilka-workspace`);
 * tool execution is handled server-side by `WorkspaceToolDispatcher`.
 *
 * Tools that duplicate native ACP capabilities (fs/*, terminal/*) are filtered
 * based on the resolved `AcpClientCapabilities` for the session.
 */
export class AcpWorkspaceBridge {
  private readonly token = randomUUID();
  private server: Server | null = null;
  private readonly filteredTools: WorkspaceToolSchema[];
  private readonly resolveLiveTools?: (context: AcpWorkspaceExecutionContext) => Promise<DomainToolSet>;
  private readonly onToolResult?: (toolName: string, args: Record<string, unknown>, result: unknown) => void;
  private readonly availableCount: number;
  private readonly initialToolNames?: string[];
  private executionContext: AcpWorkspaceExecutionContext = {};
  /** Hook state accumulated across tool executions in this bridge session. */
  private readonly hookState: { toolErrorCount: number } = { toolErrorCount: 0 };

  constructor(
    private readonly permittedToolNames: string[],
    private readonly dispatcher: WorkspaceToolDispatcher,
    private readonly toolRegistry: ToolRegistryContract,
    private readonly capabilities: AcpClientCapabilities,
    private readonly toolAfterPlan?: ResolvedToolAfterPlan,
    private readonly onToolExecute?: (toolName: string, args: Record<string, unknown>) => void,
    private readonly onToolExecuteStart?: (runId?: string) => void,
    private readonly onToolExecuteEnd?: (runId?: string) => void,
    private readonly customTools: ReadonlyMap<string, ToolDefinition> = new Map(),
    private readonly activeProjectId?: string,
    private readonly authorizeExecution?: (toolName: string, taskId?: string) => Promise<void>,
    private readonly activeAgentId?: string,
    private readonly generationRunId?: string,
    private readonly hookSink?: ScopedLifecycleSink,
    private readonly onToolError?: (runId?: string) => void,
    surfaceOptions: {
      workspaceRoot?: string;
      objective?: string;
      resolveTools?: (context: AcpWorkspaceExecutionContext) => Promise<DomainToolSet>;
      availableCount?: number;
      initialToolNames?: string[];
      attachedSkills?: AttachedSkillMetadata[];
      onToolResult?: (toolName: string, args: Record<string, unknown>, result: unknown) => void;
    } = {},
  ) {
    this.onToolResult = surfaceOptions.onToolResult;
    this.filteredTools = this.resolveFilteredTools();
    this.availableCount = surfaceOptions.availableCount ?? this.filteredTools.length;
    this.resolveLiveTools = surfaceOptions.resolveTools;
    this.initialToolNames = surfaceOptions.initialToolNames;
  }

  setObjective(_objective: string): void {}

  private async directTools(): Promise<WorkspaceToolSchema[]> {
    if (!this.resolveLiveTools) return this.filteredTools;
    const tools = await this.resolveLiveTools({ ...this.executionContext });
    return Object.entries(tools).map(([name, tool]) => ({
      name,
      description: tool.description ?? name,
      inputSchema: ((tool.inputSchema as { jsonSchema?: Record<string, unknown> })?.jsonSchema ?? tool.inputSchema) as Record<string, unknown>,
    }));
  }

  /** Returns the number of tools that will be exposed (after filtering). */
  get toolCount(): number {
    return this.availableCount;
  }

  get toolNames(): string[] {
    return this.initialToolNames ?? this.filteredTools.map((tool) => tool.name);
  }

  get toolAfterTransforms(): readonly string[] {
    return this.toolAfterPlan?.transforms ?? [];
  }

  setExecutionContext(context: AcpWorkspaceExecutionContext): void {
    this.executionContext = { ...context };
  }

  async open(): Promise<AcpWorkspaceMcpConfig> {
    if (this.server) throw new Error('ACP workspace bridge is already open');
    this.server = createServer((request, response) => void this.handleRequest(request, response));
    await listenOwnedLoopback(this.server, 'workspace');
    const address = this.server.address();
    if (!address || typeof address === 'string') throw new Error('ACP workspace bridge did not expose a TCP address');

    return {
      type: 'stdio',
      name: 'lilka-workspace',
      command: process.execPath,
      args: [resolveAcpMcpScript('acp-workspace-mcp')],
      env: [
        {
          name: 'LILKA_WORKSPACE_URL',
          value: `http://127.0.0.1:${address.port}`,
        },
        { name: 'LILKA_WORKSPACE_TOKEN', value: this.token },
      ],
    };
  }

  async close(): Promise<void> {
    if (!this.server) return;
    const server = this.server;
    this.server = null;
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.headers.authorization !== `Bearer ${this.token}`) {
      this.respond(response, 401, { error: 'Unauthorized' });
      return;
    }

    if (request.method === 'GET' && request.url === '/tools') {
      try {
        this.respond(response, 200, {
          tools: await this.directTools(),
        });
      } catch (error) {
        this.respond(response, 400, {
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }

    if (request.method === 'POST' && request.url === '/execute') {
      await this.handleExecute(request, response);
      return;
    }

    this.respond(response, 404, { error: 'Not found' });
  }

  private async handleExecute(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const raw = await this.readBody(request);
      const parsed = JSON.parse(raw) as {
        name?: string;
        arguments?: Record<string, unknown>;
      };
      const toolName = parsed.name;

      // Execution identity belongs to the captured server context. Reject it
      // before either the direct dispatcher or a live SDK tool sees input.
      if (hasForbiddenActiveKey(parsed.arguments)) throw new Error('Caller-owned execution context is forbidden');

      if (typeof toolName !== 'string' || !toolName.trim()) {
        this.respond(response, 400, { error: 'Tool name is required' });
        return;
      }

      const executionContext = { ...this.executionContext };
      const tools = this.resolveLiveTools ? await this.resolveLiveTools(executionContext) : undefined;
      if (tools ? !tools[toolName] : !this.filteredTools.some((tool) => tool.name === toolName)) throw new Error(`Tool "${toolName}" is not authorized`);
      const schema = (await this.directTools()).find((tool) => tool.name === toolName)?.inputSchema;
      if (schema && !new Ajv({ strict: false, validateFormats: false }).validate(schema, parsed.arguments ?? {})) throw new Error('Invalid tool arguments');
      const tool = tools?.[toolName];
      let result: unknown;
      if (tool) {
        if (!tool.execute) throw new Error(`Tool "${toolName}" cannot be executed by this bridge`);
        result = await this.executeLiveToolWithHooks(toolName, tool.execute, parsed.arguments ?? {}, executionContext);
      } else result = await this.executePermittedTool(toolName, this.scopedArguments(parsed.arguments ?? {}, executionContext));
      this.onToolResult?.(toolName, parsed.arguments ?? {}, result);
      this.respond(response, 200, { result, content: toMcpToolContentBlocks(result) });
    } catch (error) {
      this.respond(response, 400, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private scopedArguments(input: Record<string, unknown>, context = this.executionContext): Record<string, unknown> {
    // Project ownership is authoritative server context, never ACP input.
    const args = { ...input };
    delete args.__activeMemoryPrincipal;
    args.__activeMemoryPrincipal = context.memoryPrincipal ?? null;
    delete args.__activeProjectId;
    delete args.__activeTaskId;
    delete args.__activeConversationId;
    delete args.__activeAgentId;
    delete args.__generationRunId;
    if (this.activeProjectId) args.__activeProjectId = this.activeProjectId;
    if (this.activeAgentId) args.__activeAgentId = this.activeAgentId;
    if (context.generationRunId ?? this.generationRunId) args.__generationRunId = context.generationRunId ?? this.generationRunId;
    if (context.taskId) args.__activeTaskId = context.taskId;
    if (context.conversationId) args.__activeConversationId = context.conversationId;
    return args;
  }

  private async executePermittedTool(toolName: string, args: Record<string, unknown>): Promise<unknown> {
    await yieldToEventLoop();
    await this.authorizeExecution?.(toolName, this.executionContext.taskId);
    const runId = (args.__generationRunId as string | undefined) ?? this.generationRunId;
    this.onToolExecuteStart?.(runId);
    const operationId = randomUUID();
    const event = {
      boundary: 'tool' as const,
      phase: 'before' as const,
      operationId,
      runId: runId ?? operationId,
      planRevision: 0,
      projectId: this.activeProjectId,
      agentId: this.activeAgentId,
      conversationId: this.executionContext.conversationId,
      taskId: this.executionContext.taskId,
      toolName,
    };
    let errorPhaseEmitted = false;
    try {
      const result = await this.executeWithHooks(event, args, () => {
        errorPhaseEmitted = true;
      });
      return result;
    } catch (error) {
      if (errorPhaseEmitted) throw error;
      this.hookState.toolErrorCount += 1;
      this.onToolError?.(runId);
      const publicArgs = Object.fromEntries(Object.entries(args).filter(([key]) => !key.startsWith('__')));
      const afterError = await this.hookSink?.execute(
        {
          ...event,
          phase: 'error',
          conversationId: (args.__activeConversationId as string | undefined) ?? this.executionContext.conversationId,
          trigger: 'conversation',
          toolStatus: 'error',
          toolErrorCount: this.hookState.toolErrorCount,
        },
        {
          ...this.hookState,
          toolInput: publicArgs,
          toolError: { message: error instanceof Error ? error.message : String(error) },
        },
      );
      if (afterError?.toolRecovered && afterError.toolOutput !== undefined) {
        return unwrapBridgeHookOutput(afterError, undefined);
      }
      throw error;
    } finally {
      this.onToolExecuteEnd?.(runId);
    }
  }

  private async executeLiveToolWithHooks(
    toolName: string,
    execute: NonNullable<DomainToolSet[string]['execute']>,
    rawArgs: Record<string, unknown>,
    executionContext: AcpWorkspaceExecutionContext,
  ): Promise<unknown> {
    const toolCallId = randomUUID();
    const runId = executionContext.generationRunId ?? this.generationRunId;
    const isSingleToolProxy = isSingleToolProxyCall(toolName, rawArgs);
    const effectiveToolName = isSingleToolProxy ? (rawArgs.name as string) : toolName;
    const proxyArgKey = isSingleToolProxy ? findProxyArgKey(rawArgs) : undefined;
    const rawInnerArgs = isSingleToolProxy ? extractBridgeInnerArgs(rawArgs, proxyArgKey) : rawArgs;
    const event = {
      boundary: 'tool' as const,
      phase: 'before' as const,
      operationId: toolCallId,
      runId: runId ?? toolCallId,
      planRevision: 0,
      projectId: this.activeProjectId,
      agentId: this.activeAgentId,
      conversationId: executionContext.conversationId,
      taskId: executionContext.taskId,
      signal: executionContext.abortSignal,
      toolName: effectiveToolName,
    };
    this.onToolExecuteStart?.(runId);
    let errorPhaseEmitted = false;
    try {
      await this.authorizeExecution?.(toolName, this.executionContext.taskId);
      const before = await this.hookSink?.execute(event, { toolInput: rawInnerArgs });
      const blocked = buildBridgeBlockedResult(before);
      if (blocked) return blocked;
      const patchedInner = (before?.toolInput as Record<string, unknown> | undefined) ?? rawInnerArgs;
      const effectiveArgs = isSingleToolProxy ? rewrapBridgeProxyArgs(toolName, rawArgs, proxyArgKey, before?.toolInput ? patchedInner : null) : patchedInner;
      this.onToolExecute?.(toolName, effectiveArgs);
      const result = await execute(effectiveArgs, { toolCallId, messages: [] });
      const failureCode = toolExecutionFailureCode(result);
      if (failureCode) {
        errorPhaseEmitted = true;
        this.hookState.toolErrorCount += 1;
        this.onToolError?.(runId);
      }
      const after = await this.hookSink?.execute(
        { ...event, phase: failureCode ? 'error' : 'after', toolStatus: failureCode ? 'error' : 'success', toolErrorCount: this.hookState.toolErrorCount },
        {
          ...this.hookState,
          toolInput: patchedInner,
          toolOutput: { output: result },
          ...(failureCode ? { toolError: { code: failureCode, message: String((result as { error?: unknown })?.error ?? 'Tool execution failed') } } : {}),
        },
      );
      return attachBridgeInjectedContext(before, unwrapBridgeHookOutput(after, result));
    } catch (error) {
      if (!errorPhaseEmitted) {
        this.hookState.toolErrorCount += 1;
        this.onToolError?.(runId);
        const afterError = await this.hookSink?.execute(
          { ...event, phase: 'error', trigger: 'conversation', toolStatus: 'error', toolErrorCount: this.hookState.toolErrorCount },
          {
            ...this.hookState,
            toolInput: rawInnerArgs,
            toolError: { message: error instanceof Error ? error.message : String(error) },
          },
        );
        if (afterError?.toolRecovered && afterError.toolOutput !== undefined) {
          return unwrapBridgeHookOutput(afterError, undefined);
        }
      }
      throw error;
    } finally {
      this.onToolExecuteEnd?.(runId);
    }
  }

  private async executeWithHooks(
    event: {
      boundary: 'tool';
      phase: 'before';
      operationId: string;
      runId: string;
      planRevision: number;
      projectId?: string;
      agentId?: string;
      toolName: string;
    },
    args: Record<string, unknown>,
    onFailurePhase: () => void,
  ): Promise<unknown> {
    const publicArgs = Object.fromEntries(Object.entries(args).filter(([key]) => !key.startsWith('__')));
    const before = await this.hookSink?.execute(event, {
      toolInput: publicArgs,
    });
    const blocked = buildBridgeBlockedResult(before);
    if (blocked) return blocked;
    const patchedArgs = {
      ...((before?.toolInput as Record<string, unknown> | undefined) ?? publicArgs),
      __activeProjectId: this.activeProjectId,
      __activeAgentId: this.activeAgentId,
      __generationRunId: args.__generationRunId ?? this.generationRunId,
      __activeMemoryPrincipal: args.__activeMemoryPrincipal ?? null,
      __activeTaskId: args.__activeTaskId,
      __activeConversationId: args.__activeConversationId,
    };
    this.onToolExecute?.(event.toolName, patchedArgs);
    const result = await this.executeTool(event.toolName, patchedArgs);
    const failureCode = toolExecutionFailureCode(result);
    if (failureCode) {
      onFailurePhase();
      this.hookState.toolErrorCount += 1;
      this.onToolError?.(event.runId);
    }
    const after = await this.hookSink?.execute(
      { ...event, phase: failureCode ? 'error' : 'after', toolStatus: failureCode ? 'error' : 'success', toolErrorCount: this.hookState.toolErrorCount },
      { ...this.hookState, toolInput: publicArgs, toolOutput: { output: result } },
    );
    return attachBridgeInjectedContext(before, unwrapBridgeHookOutput(after, result));
  }

  private resolveFilteredTools(): WorkspaceToolSchema[] {
    const schemas: WorkspaceToolSchema[] = [];

    for (const name of this.permittedToolNames) {
      const definition = this.resolveToolDefinition(name);
      if (!definition) continue;
      if (this.isDuplicateOfNativeCapability(definition)) continue;

      schemas.push({
        name: definition.name,
        description: definition.description,
        inputSchema: definition.parametersSchema,
      });
    }

    return schemas;
  }

  private resolveToolDefinition(name: string) {
    return this.customTools.get(name) ?? this.dispatcher.getSchema(name) ?? this.toolRegistry.get(name) ?? null;
  }

  private async executeTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    const definition = this.resolveToolDefinition(name);
    if (!definition) throw new Error(`Workspace tool "${name}" not found`);
    const scope = {
      projectId: this.activeProjectId,
      agentId: this.activeAgentId,
      conversationId: this.executionContext.conversationId,
      taskId: this.executionContext.taskId,
      memoryPrincipal: this.executionContext.memoryPrincipal ?? undefined,
    };
    if (definition.group === WORKSPACE_TOOL_GROUP) return this.dispatcher.execute(name, args, undefined, scope);
    if (definition.execute) return definition.execute(args, this.executionContext.abortSignal, scope);
    return this.dispatcher.execute(name, args, undefined, scope);
  }

  private isDuplicateOfNativeCapability(definition: { group: string; name: string }): boolean {
    if (this.capabilities.fs?.readTextFile && definition.name === 'file_read') return true;
    if (this.capabilities.fs?.writeTextFile && definition.name === 'file_write') return true;
    if (this.capabilities.terminal && TERMINAL_COVERED_TOOL_NAMES.has(definition.name)) return true;

    return false;
  }

  private readBody(request: IncomingMessage): Promise<string> {
    const maxBodySize = 1024 * 1024; // 1MB
    return new Promise((resolve, reject) => {
      let body = '';
      let byteLength = 0;
      request.setEncoding('utf8');
      request.on('data', (chunk: string) => {
        byteLength += Buffer.byteLength(chunk);
        if (byteLength > maxBodySize) {
          request.destroy();
          reject(new Error('Request body too large'));
          return;
        }
        body += chunk;
      });
      request.on('end', () => resolve(body));
      request.on('error', reject);
    });
  }

  private respond(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  }
}

const BRIDGE_PROXY_ARG_KEYS = ['args', 'arguments', 'parameters'] as const;

function isSingleToolProxyCall(toolName: string, rawArgs: Record<string, unknown>): boolean {
  if (toolName === 'execute_tool') return typeof rawArgs.name === 'string' && rawArgs.name.trim().length > 0;
  if (toolName === 'execute_tools') {
    const isCodeMode = rawArgs.code_mode === true || (typeof rawArgs.code === 'string' && typeof rawArgs.name !== 'string');
    return !isCodeMode && typeof rawArgs.name === 'string' && rawArgs.name.trim().length > 0;
  }
  return false;
}

function findProxyArgKey(rawArgs: Record<string, unknown>): (typeof BRIDGE_PROXY_ARG_KEYS)[number] | undefined {
  return BRIDGE_PROXY_ARG_KEYS.find((key) => Boolean(rawArgs[key]) && typeof rawArgs[key] === 'object' && !Array.isArray(rawArgs[key]));
}

function extractBridgeInnerArgs(rawArgs: Record<string, unknown>, proxyArgKey: (typeof BRIDGE_PROXY_ARG_KEYS)[number] | undefined): Record<string, unknown> {
  if (proxyArgKey) return rawArgs[proxyArgKey] as Record<string, unknown>;
  const { name: _name, args: _args, arguments: _arguments, parameters: _parameters, blocking: _blocking, code_mode: _codeMode, ...rest } = rawArgs;
  return rest;
}

function rewrapBridgeProxyArgs(
  toolName: string,
  rawArgs: Record<string, unknown>,
  proxyArgKey: (typeof BRIDGE_PROXY_ARG_KEYS)[number] | undefined,
  patchedInner: Record<string, unknown> | null,
): Record<string, unknown> {
  if (!patchedInner) return rawArgs;
  const targetKey = proxyArgKey ?? (toolName === 'execute_tools' ? 'args' : 'arguments');
  return { ...rawArgs, [targetKey]: patchedInner };
}

function hasForbiddenActiveKey(value: unknown, depth = 0): boolean {
  if (depth > 4 || !value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((item) => hasForbiddenActiveKey(item, depth + 1));
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key.startsWith('__active')) return true;
    if (hasForbiddenActiveKey(entry, depth + 1)) return true;
  }
  return false;
}

function buildBridgeBlockedResult(beforeState: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (!beforeState?.toolBlocked || typeof beforeState.toolBlocked !== 'object') return null;
  const blocked = beforeState.toolBlocked as { reason?: string; hookRef?: string };
  const entries = Array.isArray(beforeState.dotAgentsAppendedContext)
    ? (beforeState.dotAgentsAppendedContext as Array<{ section?: string; content?: string }>).filter(
        (entry): entry is { section?: string; content: string } => typeof entry?.content === 'string' && entry.content.trim().length > 0,
      )
    : [];
  const injectedMemoryContext = entries.length > 0 ? entries.map((entry) => entry.content.trim()).join('\n\n') : undefined;
  return {
    success: false,
    code: 'HOOK_BLOCKED',
    error: blocked.reason ?? 'Tool execution blocked by lifecycle hook',
    ...(blocked.hookRef ? { hookRef: blocked.hookRef } : {}),
    ...(injectedMemoryContext ? { injectedMemoryContext } : {}),
  };
}

function attachBridgeInjectedContext(beforeState: Record<string, unknown> | undefined, toolResult: unknown): unknown {
  const entries = Array.isArray(beforeState?.dotAgentsAppendedContext)
    ? (beforeState.dotAgentsAppendedContext as Array<{ section?: string; content?: string }>).filter(
        (entry): entry is { section?: string; content: string } => typeof entry?.content === 'string' && entry.content.trim().length > 0,
      )
    : [];
  if (entries.length === 0) return toolResult;
  const injected = entries.map((entry) => entry.content.trim()).join('\n\n');
  if (typeof toolResult === 'string') return `${injected}\n\n${toolResult}`;
  if (toolResult && typeof toolResult === 'object' && !Array.isArray(toolResult)) {
    return { ...(toolResult as Record<string, unknown>), injectedMemoryContext: injected };
  }
  return { output: toolResult, injectedMemoryContext: injected };
}

function unwrapBridgeHookOutput(afterState: Record<string, unknown> | undefined, fallback: unknown): unknown {
  if (!afterState || afterState.toolOutput === undefined) return fallback;
  if (
    afterState.toolOutput &&
    typeof afterState.toolOutput === 'object' &&
    !Array.isArray(afterState.toolOutput) &&
    'output' in (afterState.toolOutput as Record<string, unknown>) &&
    Object.keys(afterState.toolOutput as Record<string, unknown>).length === 1
  ) {
    return (afterState.toolOutput as { output: unknown }).output;
  }
  return afterState.toolOutput;
}
