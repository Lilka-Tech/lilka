import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { McpConnectionContract } from '@/server/lilka/mcps/domain/contracts/mcp-connection.contract';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import type { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import { parseHookCommandOutput } from '@/server/shared/helpers/hook-command-output.helper';
import { type BehaviorHookKey, HOOKABLE_BEHAVIOR_KEYS, type HookHandler, type LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';
import type { SystemBehaviorKey } from '@/server/shared/types/system-behavior';
import { BehaviorAgencyRunnerService } from './behavior-agency-runner.service';
import { HookCommandExecutorService } from './hook-command-executor.service';

@Injectable()
export class LifecycleHookExecutorService {
  constructor(
    @InjectPinoLogger(LifecycleHookExecutorService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly agencyRunner?: BehaviorAgencyRunnerService,
    @Optional() private readonly commandExecutor?: HookCommandExecutorService,
    @Optional() @Inject(McpConnectionContract) private readonly mcpConnection?: McpConnectionContract,
    @Optional() @InjectRepository(McpEntity) private readonly mcps?: Repository<McpEntity>,
  ) {}

  async collectAdditionalContext(binding: BehaviorHookBindingEntity, handler: HookHandler, payload: LifecycleHookPayload): Promise<string | null> {
    switch (handler.type) {
      case 'command': {
        const result = await this.commandExecutor?.executeWithOutput(binding, handler, payload);
        if (!result || result.exitCode !== 0) {
          if (result && result.exitCode !== 0) throw new Error(`Hook command exited with code ${result.exitCode}`);
          return null;
        }
        return result.stdout.trim() || null;
      }
      case 'mcp_tool':
        return this.collectMcpToolContext(binding, handler, payload);
      case 'behavior':
      case 'agency':
        return null;
      default:
        return null;
    }
  }

  async execute(binding: BehaviorHookBindingEntity, handler: HookHandler, payload: LifecycleHookPayload): Promise<void> {
    switch (handler.type) {
      case 'behavior': {
        const behaviorKey = binding.behaviorKey as BehaviorHookKey;
        if (!HOOKABLE_BEHAVIOR_KEYS.includes(behaviorKey)) {
          this.logger.warn({ bindingId: binding.id, behaviorKey }, 'Unsupported behavior hook key');
          return;
        }
        await this.agencyRunner?.run(binding, behaviorKey as SystemBehaviorKey, handler, payload);
        return;
      }
      case 'agency':
        this.logger.warn({ bindingId: binding.id }, 'Legacy agency hook handler is no longer supported; migrate to behavior handlers');
        return;
      case 'command':
        await this.commandExecutor?.execute(binding, handler, payload);
        return;
      case 'mcp_tool':
        await this.executeMcpTool(binding, handler, payload);
        return;
      default:
        this.logger.warn({ bindingId: binding.id, handlerType: handler.type }, 'Unsupported hook handler type');
    }
  }

  private async collectMcpToolContext(binding: BehaviorHookBindingEntity, handler: HookHandler, payload: LifecycleHookPayload): Promise<string | null> {
    if (!this.mcpConnection || !this.mcps || !handler.server?.trim() || !handler.tool?.trim()) return null;
    const mcp = await this.mcps.findOne({ where: { name: handler.server.trim() } as never });
    if (!mcp) {
      this.logger.warn({ server: handler.server, bindingId: binding.id }, 'MCP server not found for hook');
      return null;
    }
    if (!this.mcpConnection.isConnected(mcp.id)) await this.mcpConnection.connect(mcp);
    const args = expandHookInput(handler.input ?? {}, payload);
    const limit = handler.additionalContextLimit ?? 12_000;
    const result = await this.mcpConnection.callTool(mcp.id, handler.tool?.trim(), args);
    return parseMcpHookToolResult(result, limit);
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
    const toolName = handler.tool?.trim();
    if (!toolName) return;
    const run = async () => {
      await this.mcpConnection?.callTool(mcp.id, toolName, args);
    };
    if (handler.async) {
      void run().catch((error) =>
        this.logger.warn({ bindingId: binding.id, error: error instanceof Error ? error.message : String(error) }, 'Async MCP hook failed'),
      );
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
    agent_id: payload.agentId,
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

function parseMcpHookToolResult(result: unknown, limit: number): string | null {
  const text = extractMcpToolText(result);
  if (!text) return null;
  return parseHookCommandOutput(text, limit) || null;
}

function extractMcpToolText(result: unknown): string {
  if (!result || typeof result !== 'object') return '';
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return typeof result === 'string' ? result : JSON.stringify(result);
  return content
    .map((part) => {
      if (!part || typeof part !== 'object') return '';
      const typed = part as { type?: string; text?: string };
      return typed.type === 'text' && typed.text ? typed.text : '';
    })
    .filter(Boolean)
    .join('\n');
}
