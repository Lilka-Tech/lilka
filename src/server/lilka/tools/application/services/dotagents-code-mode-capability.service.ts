import { Injectable } from '@nestjs/common';
import type { ToolExecutionScope } from '../../domain/types/tool.types';
import { CodeModeRunnerService } from './code-mode-runner.service';

/**
 * `code_mode` capability surface for DotAgents bridge tools. The dispatcher is
 * captured per turn in `ToolExecutionScope`; this service only forwards the
 * model's code to the runner and never resolves tools on its own.
 */
@Injectable()
export class DotAgentsCodeModeCapabilityService {
  constructor(private readonly runner: CodeModeRunnerService) {}

  build(scope?: ToolExecutionScope): Record<string, unknown> {
    return {
      run: (input: unknown) => this.run(scope, input),
    };
  }

  private run(scope: ToolExecutionScope | undefined, input: unknown): AsyncGenerator<unknown, void, unknown> {
    const record = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
    const dispatch = scope?.codeMode?.dispatch;
    if (!dispatch) throw new Error('Code mode is unavailable outside a tool-enabled turn.');
    return this.runner.run({
      code: String(record.code ?? ''),
      dispatch,
      parentToolCallId: typeof record.parentToolCallId === 'string' ? record.parentToolCallId : (scope?.codeMode?.parentToolCallId ?? undefined),
      abortSignal: isAbortSignal(record.signal) ? record.signal : undefined,
      timeoutMs: typeof record.timeoutMs === 'number' ? record.timeoutMs : undefined,
    });
  }
}

function isAbortSignal(value: unknown): value is AbortSignal {
  return (
    !!value && typeof value === 'object' && typeof (value as AbortSignal).aborted === 'boolean' && typeof (value as AbortSignal).addEventListener === 'function'
  );
}
