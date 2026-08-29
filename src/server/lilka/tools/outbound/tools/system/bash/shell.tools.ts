import { Injectable } from '@nestjs/common';
import { RunShellCommandUseCase } from '@/server/lilka/terminal/domain/use-cases/run-shell-command.use-case';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

@Injectable()
export class ShellToolsProvider {
  constructor(private readonly runShellCommandUseCase: RunShellCommandUseCase) {}

  build(): Record<string, ToolDefinition> {
    return {
      run_shell: {
        name: 'run_shell',
        description:
          'Execute a shell command in the workspace through an ephemeral PTY session. Returns combined stdout/stderr output, exit code, signal, and timeout status. Use for build/test commands, repository inspection, and CLI tools when no narrower tool exists. Prefer read-only commands before mutations, set cwd explicitly when needed, and avoid destructive commands unless the user clearly asked for them.',
        group: 'system',
        parametersSchema: {
          type: 'object',
          properties: {
            command: { type: 'string', description: 'Shell command to execute exactly as written.' },
            cwd: { type: 'string', description: 'Working directory. Defaults to the current workspace path.' },
            timeoutMs: { type: 'number', description: 'Optional timeout in milliseconds (max 120000)' },
          },
          required: ['command'],
        },
        execute: async (args: { command: string; cwd?: string; timeoutMs?: number; useRtk?: boolean }, abortSignal?: AbortSignal) => {
          const result = await this.runShellCommandUseCase.execute({
            command: args.useRtk ? `rtk ${args.command}` : args.command,
            cwd: args.cwd,
            timeoutMs: args.timeoutMs,
            abortSignal,
          });
          return {
            output: result.output,
            exitCode: result.exitCode,
            signal: result.signal ?? null,
            timedOut: result.timedOut,
          };
        },
      },
    };
  }
}
