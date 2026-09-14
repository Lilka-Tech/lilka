import { spawn } from 'node:child_process';
import { platform } from 'node:os';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { McpConnectionContract } from '@/server/lilka/mcps/domain/contracts/mcp-connection.contract';
import { TaskExecutionContract } from '@/server/lilka/triggers/domain/contracts/task-execution.contract';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import type { HookHandler, LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';
import { BehaviorBindingService } from './behavior-binding.service';
import { createHookTriggerExecutionEnvelope } from './lifecycle-hook-trigger-envelope';

@Injectable()
export class LifecycleHookExecutorService {
  constructor(
    @InjectPinoLogger(LifecycleHookExecutorService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly taskExecution?: TaskExecutionContract,
    @Optional() private readonly binding?: BehaviorBindingService,
    @Optional() @Inject(McpConnectionContract) private readonly mcpConnection?: McpConnectionContract,
    @Optional() @InjectRepository(McpEntity) private readonly mcps?: Repository<McpEntity>,
  ) {}

  async execute(binding: BehaviorHookBindingEntity, handler: HookHandler, payload: LifecycleHookPayload): Promise<void> {
    switch (handler.type) {
      case 'agency':
        await this.executeAgency(binding, handler, payload);
        return;
      case 'command':
        await this.executeCommand(binding, handler, payload);
        return;
      case 'mcp_tool':
        await this.executeMcpTool(binding, handler, payload);
        return;
      default:
        this.logger.warn({ bindingId: binding.id, handlerType: handler.type }, 'Unsupported hook handler type');
    }
  }

  private async executeAgency(binding: BehaviorHookBindingEntity, handler: HookHandler, payload: LifecycleHookPayload): Promise<void> {
    if (!this.taskExecution || !this.binding) return;
    const bound = await this.binding.resolve(binding.behaviorKey, binding.projectId);
    if (!bound.agencyId) {
      this.logger.warn({ bindingId: binding.id }, 'Behavior agency not found for hook');
      return;
    }
    const lines = [
      `Lifecycle hook: ${payload.hookEvent}`,
      handler.prompt?.trim() ? `Hook prompt:\n${handler.prompt.trim()}` : null,
      payload.conversationId ? `Conversation: ${payload.conversationId}` : null,
      payload.toolName ? `Tool: ${payload.toolName}` : null,
      payload.userPrompt ? `User prompt:\n${payload.userPrompt}` : null,
    ].filter(Boolean);
    const input = lines.join('\n\n');
    const envelope = createHookTriggerExecutionEnvelope({
      hookBindingId: binding.id,
      hookEvent: payload.hookEvent,
      projectId: binding.projectId,
      source: {
        conversationId: payload.conversationId,
        messageId: payload.messageId,
        hookEvent: payload.hookEvent,
        toolName: payload.toolName,
      },
      workflowMode: handler.workflowMode,
      stepIds: handler.stepIds,
    });
    const [task, err] = await this.taskExecution.createAgencyTask(bound.agencyId, input, {
      projectId: binding.projectId,
      triggerExecution: envelope,
    });
    if (err || !task) {
      this.logger.error({ bindingId: binding.id, error: err?.message }, 'Failed to create agency task for hook');
      return;
    }
    if (handler.async) this.taskExecution.executeSafely(task.id);
    else await this.taskExecution.execute(task.id);
  }

  private async executeCommand(binding: BehaviorHookBindingEntity, handler: HookHandler, payload: LifecycleHookPayload): Promise<void> {
    const command = (platform() === 'win32' ? handler.commandWindows : handler.command)?.trim() ?? handler.command?.trim();
    if (!command) return;
    const stdinPayload = JSON.stringify({
      hook_event_name: payload.hookEvent,
      session_id: payload.sessionId ?? payload.conversationId ?? null,
      cwd: payload.cwd ?? null,
      conversation_id: payload.conversationId ?? null,
      message_id: payload.messageId ?? null,
      tool_name: payload.toolName ?? null,
      tool_input: payload.toolInput ?? null,
      user_prompt: payload.userPrompt ?? null,
      model: payload.model ?? null,
      behavior_key: binding.behaviorKey,
      hook_binding_id: binding.id,
    });
    const timeoutMs = (handler.timeoutSec ?? 600) * 1000;
    const run = () =>
      new Promise<void>((resolve, reject) => {
        const child = spawn(command, { shell: true, cwd: payload.cwd ?? process.cwd(), stdio: ['pipe', 'pipe', 'pipe'] });
        let stderr = '';
        child.stderr.on('data', (chunk) => {
          stderr += String(chunk);
        });
        child.stdin.write(stdinPayload);
        child.stdin.end();
        const timer = setTimeout(() => {
          child.kill('SIGTERM');
          reject(new Error(`Hook command timed out after ${handler.timeoutSec ?? 600}s`));
        }, timeoutMs);
        child.on('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          if (code === 0) resolve();
          else reject(new Error(stderr.trim() || `Hook command exited with code ${code}`));
        });
      });
    if (handler.async) {
      void run().catch((error) => this.logger.warn({ bindingId: binding.id, error: error instanceof Error ? error.message : String(error) }, 'Async hook command failed'));
      return;
    }
    await run();
  }

  private async executeMcpTool(binding: BehaviorHookBindingEntity, handler: HookHandler, payload: LifecycleHookPayload): Promise<void> {
    if (!this.mcpConnection || !this.mcps || !handler.server?.trim() || !handler.tool?.trim()) return;
    const mcp = await this.mcps.findOne({ where: { name: handler.server.trim() } as never });
    if (!mcp) {
      this.logger.warn({ server: handler.server, bindingId: binding.id }, 'MCP server not found for hook');
      return;
    }
    if (!this.mcpConnection.isConnected(mcp.id)) await this.mcpConnection.connect(mcp);
    const args = expandHookInput(handler.input ?? {}, payload);
    const run = async () => {
      await this.mcpConnection!.callTool(mcp.id, handler.tool!.trim(), args);
    };
    if (handler.async) {
      void run().catch((error) => this.logger.warn({ bindingId: binding.id, error: error instanceof Error ? error.message : String(error) }, 'Async MCP hook failed'));
      return;
    }
    await run();
  }
}

function expandHookInput(template: Record<string, string>, payload: LifecycleHookPayload): Record<string, unknown> {
  const context: Record<string, unknown> = {
    hook_event_name: payload.hookEvent,
    session_id: payload.sessionId ?? payload.conversationId,
    conversation_id: payload.conversationId,
    message_id: payload.messageId,
    tool_name: payload.toolName,
    tool_input: payload.toolInput,
    user_prompt: payload.userPrompt,
  };
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(template)) {
    output[key] = expandTemplate(value, context);
  }
  return output;
}

function expandTemplate(template: string, context: Record<string, unknown>): unknown {
  const fullMatch = template.match(/^\$\{([^}]+)\}$/);
  if (fullMatch) return readPath(context, fullMatch[1]);
  return template.replace(/\$\{([^}]+)\}/g, (_, path: string) => {
    const value = readPath(context, path);
    return value == null ? '' : String(value);
  });
}

function readPath(context: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((current, segment) => {
    if (!current || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[segment];
  }, context);
}
