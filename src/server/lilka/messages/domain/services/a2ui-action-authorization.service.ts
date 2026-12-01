import type { ActionPayload } from '@a2ui/web_core/state';
import { Injectable } from '@nestjs/common';
import type { ResolvedAgentCapabilities } from '@/server/lilka/messages/domain/services/agent-capability-resolver.service';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

export type AuthorizedA2uiAction =
  | { kind: 'user_message'; text: string }
  | { kind: 'tool'; toolName: string; input: Record<string, unknown> }
  | { kind: 'ack'; note: string };

export type A2uiActionAuthorizationResult = { ok: true; action: AuthorizedA2uiAction } | { ok: false; code: string; message: string };

const BLOCKED_CONTEXT_KEYS = new Set(['script', 'eval', 'href', 'javascript', 'code']);

@Injectable()
export class A2uiActionAuthorizationService {
  authorize(payload: ActionPayload, capabilities: ResolvedAgentCapabilities): A2uiActionAuthorizationResult {
    for (const key of Object.keys(payload.context ?? {})) {
      if (BLOCKED_CONTEXT_KEYS.has(key.toLowerCase())) {
        return { ok: false, code: 'blocked_context_key', message: `Context key "${key}" is not allowed.` };
      }
    }

    const lilkaTool = payload.context?.lilkaTool;
    if (lilkaTool && typeof lilkaTool === 'object') {
      const record = lilkaTool as Record<string, unknown>;
      const toolName = typeof record.name === 'string' ? record.name.trim() : '';
      const input = record.input && typeof record.input === 'object' ? (record.input as Record<string, unknown>) : {};
      if (!toolName) return { ok: false, code: 'invalid_tool', message: 'lilkaTool.name is required.' };
      const allowed = new Set(
        capabilities.toolPermissions
          .filter((permission) => permission.kind === ToolCallPermissionKind.TOOL && permission.tool?.name)
          .map((permission) => permission.tool?.name)
          .filter((name): name is string => Boolean(name)),
      );
      if (!allowed.has(toolName)) {
        return { ok: false, code: 'tool_not_authorized', message: `Tool "${toolName}" is not authorized for this agent.` };
      }
      return { ok: true, action: { kind: 'tool', toolName, input } };
    }

    const userMessage =
      (typeof payload.userMessage === 'string' && payload.userMessage.trim()) ||
      (typeof payload.context?.userMessage === 'string' && payload.context.userMessage.trim()) ||
      '';
    if (userMessage) {
      return { ok: true, action: { kind: 'user_message', text: userMessage.slice(0, 8_000) } };
    }

    return { ok: true, action: { kind: 'ack', note: `Action "${payload.name}" handled client-side only.` } };
  }
}
