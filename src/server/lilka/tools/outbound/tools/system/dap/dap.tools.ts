import { Injectable } from '@nestjs/common';
import { DapSessionManager } from '@/server/lilka/dap/domain/services/dap-session.manager';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

const DEBUG_TOOL_GROUP = 'debug';

function formatOutput(data: unknown): string {
  if (data === undefined || data === null) return 'Success';
  const str = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  return str.length > 500 ? `${str.substring(0, 500)}... (truncated)` : str;
}

@Injectable()
export class DapToolsProvider {
  constructor(private readonly sessionManager: DapSessionManager) {}

  build(): Record<string, ToolDefinition> {
    return {
      debug_launch: {
        name: 'debug_launch',
        description: 'Launch a debug session using node or python.',
        group: DEBUG_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string', description: 'Unique session ID.' },
            strategy: { type: 'string', enum: ['node', 'python'], description: 'Strategy to use.' },
            file: { type: 'string', description: 'Path to the file to debug.' },
          },
          required: ['sessionId', 'strategy', 'file'],
        },
        execute: async ({ sessionId, strategy, file }: { sessionId: string; strategy: 'node' | 'python'; file: string }) => {
          const session = this.sessionManager.createSession(sessionId);
          await session.launch(strategy, file);
          return formatOutput('Session launched successfully.');
        },
      },
      debug_set_breakpoint: {
        name: 'debug_set_breakpoint',
        description: 'Set breakpoints in a file.',
        group: DEBUG_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string', description: 'Session ID.' },
            file: { type: 'string', description: 'File path.' },
            lines: { type: 'array', items: { type: 'number' }, description: 'Line numbers.' },
          },
          required: ['sessionId', 'file', 'lines'],
        },
        execute: async ({ sessionId, file, lines }: { sessionId: string; file: string; lines: number[] }) => {
          const session = this.sessionManager.getSession(sessionId);
          if (!session) throw new Error('Session not found');
          const result = await session.setBreakpoints(file, lines);
          return formatOutput(result);
        },
      },
      debug_continue: {
        name: 'debug_continue',
        description: 'Continue execution.',
        group: DEBUG_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
          },
          required: ['sessionId'],
        },
        execute: async ({ sessionId }: { sessionId: string }) => {
          const session = this.sessionManager.getSession(sessionId);
          if (!session) throw new Error('Session not found');
          const result = await session.continue();
          return formatOutput(result);
        },
      },
      debug_step: {
        name: 'debug_step',
        description: 'Step over the next line of code.',
        group: DEBUG_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
          },
          required: ['sessionId'],
        },
        execute: async ({ sessionId }: { sessionId: string }) => {
          const session = this.sessionManager.getSession(sessionId);
          if (!session) throw new Error('Session not found');
          const result = await session.step();
          return formatOutput(result);
        },
      },
      debug_evaluate: {
        name: 'debug_evaluate',
        description: 'Evaluate an expression in the current context.',
        group: DEBUG_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            expression: { type: 'string' },
          },
          required: ['sessionId', 'expression'],
        },
        execute: async ({ sessionId, expression }: { sessionId: string; expression: string }) => {
          const session = this.sessionManager.getSession(sessionId);
          if (!session) throw new Error('Session not found');
          const result = await session.evaluate(expression);
          return formatOutput(result);
        },
      },
      debug_stack_trace: {
        name: 'debug_stack_trace',
        description: 'Get the current stack trace.',
        group: DEBUG_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
          },
          required: ['sessionId'],
        },
        execute: async ({ sessionId }: { sessionId: string }) => {
          const session = this.sessionManager.getSession(sessionId);
          if (!session) throw new Error('Session not found');
          const result = await session.stackTrace();
          return formatOutput(result);
        },
      },
      debug_scopes: {
        name: 'debug_scopes',
        description: 'Get scopes for a frame.',
        group: DEBUG_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            frameId: { type: 'number' },
          },
          required: ['sessionId', 'frameId'],
        },
        execute: async ({ sessionId, frameId }: { sessionId: string; frameId: number }) => {
          const session = this.sessionManager.getSession(sessionId);
          if (!session) throw new Error('Session not found');
          const result = await session.scopes(frameId);
          return formatOutput(result);
        },
      },
      debug_disconnect: {
        name: 'debug_disconnect',
        description: 'Disconnect and close the debug session.',
        group: DEBUG_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
          },
          required: ['sessionId'],
        },
        execute: async ({ sessionId }: { sessionId: string }) => {
          await this.sessionManager.disconnectSession(sessionId);
          return formatOutput('Session disconnected.');
        },
      },
    };
  }
}
