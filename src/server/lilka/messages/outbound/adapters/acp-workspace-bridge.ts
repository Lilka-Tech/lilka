import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import type { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import type { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { type ToolDefinition, WORKSPACE_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';
import { yieldToEventLoop } from '@/server/shared/helpers/yield-event-loop.helper';
import type { ResolvedToolAfterPlan } from '@/server/shared/hooks/tool-after-plan';
import type { ActionSurfaceConfig, ActionSurfaceTraceEvent } from '@/server/shared/types/action-surface';
import type { AttachedSkillMetadata, DomainToolSet } from '@/server/shared/types/message-generation.type';
import { createActionSurfaceRuntime } from '../../domain/action-surface/action-provider-registry';
import { AcpActionSurfaceSession } from './acp-action-surface-session';
import { resolveAcpMcpScript } from './acp-mcp-script-path';
import type { AcpClientCapabilities } from './acp-types';

export type AcpWorkspaceMcpConfig = {
  type: 'stdio';
  name: 'lilka-workspace';
  command: string;
  args: string[];
  env: Array<{ name: string; value: string }>;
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
  private actionSession: AcpActionSurfaceSession;
  private readonly createActionSession: (objective: string) => AcpActionSurfaceSession;
  private readonly availableCount: number;
  private executionContext: { taskId?: string; conversationId?: string } = {};

  constructor(
    private readonly permittedToolNames: string[],
    private readonly dispatcher: WorkspaceToolDispatcher,
    private readonly toolRegistry: ToolRegistryContract,
    private readonly capabilities: AcpClientCapabilities,
    private readonly toolAfterPlan?: ResolvedToolAfterPlan,
    private readonly onToolExecute?: (toolName: string, args: Record<string, unknown>) => void,
    private readonly onToolExecuteStart?: () => void,
    private readonly onToolExecuteEnd?: () => void,
    private readonly customTools: ReadonlyMap<string, ToolDefinition> = new Map(),
    private readonly activeProjectId?: string,
    private readonly authorizeExecution?: (toolName: string, taskId?: string) => Promise<void>,
    private readonly activeAgentId?: string,
    private readonly generationRunId?: string,
    private readonly hookSink?: ScopedLifecycleSink,
    surfaceOptions: {
      workspaceRoot?: string;
      objective?: string;
      config?: Partial<ActionSurfaceConfig> | null;
      resolveTools?: () => Promise<DomainToolSet>;
      availableCount?: number;
      attachedSkills?: AttachedSkillMetadata[];
      onTrace?: (event: ActionSurfaceTraceEvent) => void | Promise<void>;
    } = {},
  ) {
    this.filteredTools = this.resolveFilteredTools();
    this.availableCount = surfaceOptions.availableCount ?? this.filteredTools.length;
    this.createActionSession = (objective: string) => {
      const runtime = createActionSurfaceRuntime({
        system: 'system2',
        workspaceRoot: surfaceOptions.workspaceRoot,
        userMessages: [objective],
        config: surfaceOptions.config,
        attachedSkills: surfaceOptions.attachedSkills,
        resolveTools:
          surfaceOptions.resolveTools ??
          (async () =>
            Object.fromEntries(
              this.filteredTools.flatMap((schema) => {
                const definition = this.resolveToolDefinition(schema.name);
                if (!definition) return [];
                return [
                  [
                    schema.name,
                    {
                      description: schema.description,
                      inputSchema: schema.inputSchema,
                      execute: async (args: Record<string, unknown>) => this.executePermittedTool(schema.name, this.scopedArguments(args)),
                    },
                  ],
                ];
              }),
            ) as DomainToolSet),
      });
      return new AcpActionSurfaceSession(runtime, surfaceOptions.onTrace, surfaceOptions.config?.maxSteps);
    };
    this.actionSession = this.createActionSession(surfaceOptions.objective ?? 'Discover authorized workspace capabilities');
  }

  setObjective(objective: string): void {
    this.actionSession = this.createActionSession(objective);
  }

  /** Returns the number of tools that will be exposed (after filtering). */
  get toolCount(): number {
    return this.availableCount;
  }

  get toolNames(): string[] {
    return this.filteredTools.map((tool) => tool.name);
  }

  get toolAfterTransforms(): readonly string[] {
    return this.toolAfterPlan?.transforms ?? [];
  }

  setExecutionContext(context: { taskId?: string; conversationId?: string }): void {
    this.executionContext = { ...context };
  }

  async open(): Promise<AcpWorkspaceMcpConfig> {
    if (this.server) throw new Error('ACP workspace bridge is already open');
    this.server = createServer((request, response) => void this.handleRequest(request, response));
    await new Promise<void>((resolve, reject) => {
      this.server?.once('error', reject);
      this.server?.listen(0, '127.0.0.1', () => resolve());
    });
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
          tools: await this.actionSession.tools(),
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

      if (typeof toolName !== 'string' || !toolName.trim()) {
        this.respond(response, 400, { error: 'Tool name is required' });
        return;
      }

      const result = await this.actionSession.submit(toolName, parsed.arguments ?? {});
      this.respond(response, 200, { result });
    } catch (error) {
      this.respond(response, 400, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private scopedArguments(input: Record<string, unknown>): Record<string, unknown> {
    // Project ownership is authoritative server context, never ACP input.
    const args = { ...input };
    delete args.__activeProjectId;
    delete args.__activeTaskId;
    delete args.__activeConversationId;
    delete args.__activeAgentId;
    delete args.__generationRunId;
    if (this.activeProjectId) args.__activeProjectId = this.activeProjectId;
    if (this.activeAgentId) args.__activeAgentId = this.activeAgentId;
    if (this.generationRunId) args.__generationRunId = this.generationRunId;
    if (this.executionContext.taskId) args.__activeTaskId = this.executionContext.taskId;
    if (this.executionContext.conversationId) args.__activeConversationId = this.executionContext.conversationId;
    return args;
  }

  private async executePermittedTool(toolName: string, args: Record<string, unknown>): Promise<unknown> {
    await yieldToEventLoop();
    await this.authorizeExecution?.(toolName, this.executionContext.taskId);
    this.onToolExecuteStart?.();
    const operationId = randomUUID();
    const event = {
      boundary: 'tool' as const,
      phase: 'before' as const,
      operationId,
      runId: this.generationRunId ?? operationId,
      planRevision: 0,
      projectId: this.activeProjectId,
      agentId: this.activeAgentId,
      toolName,
    };
    try {
      const result = await this.executeWithHooks(event, args);
      return result;
    } catch (error) {
      await this.hookSink?.execute({ ...event, phase: 'error' }, {});
      throw error;
    } finally {
      this.onToolExecuteEnd?.();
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
  ): Promise<unknown> {
    const publicArgs = Object.fromEntries(Object.entries(args).filter(([key]) => !key.startsWith('__')));
    const before = await this.hookSink?.execute(event, {
      toolInput: publicArgs,
    });
    const patchedArgs = {
      ...((before?.toolInput as Record<string, unknown> | undefined) ?? publicArgs),
      __activeProjectId: this.activeProjectId,
      __activeAgentId: this.activeAgentId,
      __generationRunId: this.generationRunId,
      __activeTaskId: this.executionContext.taskId,
      __activeConversationId: this.executionContext.conversationId,
    };
    this.onToolExecute?.(event.toolName, patchedArgs);
    const result = await this.executeTool(event.toolName, patchedArgs);
    const after = await this.hookSink?.execute({ ...event, phase: 'after' }, { toolOutput: { output: result } });
    return (after?.toolOutput as { output?: unknown } | undefined)?.output ?? result;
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
    if (definition.group === WORKSPACE_TOOL_GROUP) return this.dispatcher.execute(name, args);
    if (definition.execute) return definition.execute(args);
    return this.dispatcher.execute(name, args);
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
