import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueryFailedError } from 'typeorm';
import { MemoryReconciliationRequiredError } from '@/server/lilka/memories/domain/services/memory-reconciliation-required.error';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { HARNESS_CONTROL_TOOL_GROUP, WORKSPACE_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';

@Injectable()
export class WorkspaceToolDispatcher {
  constructor(
    @InjectPinoLogger(WorkspaceToolDispatcher.name)
    private readonly logger: PinoLogger,
    private readonly toolRegistry: ToolRegistryContract,
  ) {}

  private getMap(): Map<string, ToolDefinition> {
    const workspaceTools = new Map<string, ToolDefinition>();
    for (const tool of this.toolRegistry.values()) {
      if (tool.group === WORKSPACE_TOOL_GROUP || tool.group === HARNESS_CONTROL_TOOL_GROUP) {
        workspaceTools.set(tool.name, tool);
      }
    }
    return workspaceTools;
  }

  has(name: string): boolean {
    const result = this.getMap().has(name);
    this.logger.debug(`WorkspaceToolDispatcher.has name="${name}" result=${result}`);
    return result;
  }

  getSchema(name: string): ToolDefinition | null {
    const result = this.getMap().get(name);
    this.logger.debug(`WorkspaceToolDispatcher.getSchema name="${name}" found=${!!result}`);
    return result ?? null;
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    abortSignal?: AbortSignal,
    scope?: import('@/server/lilka/tools/domain/types/tool.types').ToolExecutionScope,
  ): Promise<unknown> {
    this.logger.debug(`WorkspaceToolDispatcher.execute name="${name}"`);
    const tool = this.getMap().get(name);
    if (!tool || !tool.execute) {
      throw new Error(`Workspace tool "${name}" not found or has no execute handler`);
    }
    try {
      // Discard forged internal IDs before injecting the context captured by the server.
      const {
        __activeProjectId: _project,
        __activeAgentId: _agent,
        __activeConversationId: _conversation,
        __activeTaskId: _task,
        __activeMemoryPrincipal: _principal,
        ...publicArgs
      } = args;
      const scopedArgs = {
        ...publicArgs,
        ...(scope?.projectId != null ? { __activeProjectId: scope.projectId } : {}),
        ...(scope?.agentId != null ? { __activeAgentId: scope.agentId } : {}),
        ...(scope?.conversationId != null ? { __activeConversationId: scope.conversationId } : {}),
        ...(scope?.taskId != null ? { __activeTaskId: scope.taskId } : {}),
        ...(scope?.memoryPrincipal != null ? { __activeMemoryPrincipal: scope.memoryPrincipal } : {}),
      };
      return await tool.execute(scopedArgs, abortSignal, scope);
    } catch (error) {
      const failure = this.toFailure(name, error);
      this.logger.error(`Workspace tool ${name} failed code=${failure.code} error=${failure.error}`);
      return failure;
    }
  }

  listAll(): ToolDefinition[] {
    const result = Array.from(this.getMap().values());
    this.logger.debug(`WorkspaceToolDispatcher.listAll count=${result.length}`);
    return result;
  }

  private toFailure(name: string, error: unknown) {
    if (error instanceof MemoryReconciliationRequiredError) {
      return this.buildFailure({
        error: 'Memory provider result requires reconciliation.',
        code: 'MEMORY_RECONCILIATION_REQUIRED',
        cause: 'A previous provider mutation has an unresolved result.',
        nextStep:
          'Do not retry or change arguments to bypass this state. Report the partial result and use Lilka batch recovery before further writes to this provider store.',
        details: { tool: name },
      });
    }
    const message = this.getErrorMessage(error);
    const sqliteCode = this.getSqliteCode(error);
    if (sqliteCode === 'SQLITE_CONSTRAINT') {
      return this.buildFailure({
        error: message,
        code: 'WORKSPACE_TOOL_CONSTRAINT',
        cause:
          'A database constraint rejected the tool input. Usually this means a referenced ID does not exist, a required relation is invalid, or the requested state conflicts with existing data.',
        nextStep: `Call the relevant list/query tool to get current IDs and state, then retry ${name} with valid references.`,
        details: { tool: name, sqliteCode },
      });
    }

    const lower = message.toLowerCase();
    if (lower.includes('not found')) {
      return this.buildFailure({
        error: message,
        code: 'WORKSPACE_TOOL_NOT_FOUND',
        cause: 'The tool input references a resource that is not present in the current workspace database.',
        nextStep: `Refresh the resource list, pick an existing ID, then retry ${name}.`,
        details: { tool: name },
      });
    }

    if (lower.includes('permission') || lower.includes('denied')) {
      return this.buildFailure({
        error: message,
        code: 'WORKSPACE_TOOL_PERMISSION_DENIED',
        cause: 'The agent does not have permission or configuration required for this tool action.',
        nextStep: 'Review the agent tool permissions and related provider/MCP configuration, then retry.',
        details: { tool: name },
      });
    }

    return this.buildFailure({
      error: message,
      code: 'WORKSPACE_TOOL_EXECUTION_ERROR',
      cause: 'The workspace tool failed while processing the request.',
      nextStep: `Review the input and logs for ${name}, then retry with corrected arguments.`,
      details: { tool: name },
    });
  }

  private buildFailure(options: { error: string; code: string; cause: string; nextStep: string; details?: Record<string, unknown> }) {
    return {
      success: false,
      error: options.error,
      code: options.code,
      cause: options.cause,
      nextStep: options.nextStep,
      ...(options.details ? { details: options.details } : {}),
    };
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message.trim()) return error.message;
    return String(error);
  }

  private getSqliteCode(error: unknown): string | null {
    if (error instanceof QueryFailedError) {
      const driverError = error.driverError as { code?: unknown };
      return typeof driverError.code === 'string' ? driverError.code : null;
    }
    if (error && typeof error === 'object' && 'code' in error) {
      const code = (error as { code?: unknown }).code;
      return typeof code === 'string' ? code : null;
    }
    return null;
  }
}
