import { Injectable } from '@nestjs/common';
import type { ToolExecutionScope } from '../../domain/types/tool.types';
import { CodeModeRunnerService } from './code-mode-runner.service';

/**
 * `code_mode` capability surface for DotAgents bridge tools. The dispatcher is
 * captured per turn in `ToolExecutionScope`; this service only forwards the
 * model's code to the runner and never resolves tools on its own.
 */
type CodeModeScopeWithTools = NonNullable<ToolExecutionScope['codeMode']> & {
  listTools?: () => Promise<string[]> | string[];
};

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
    const codeMode = scope?.codeMode as CodeModeScopeWithTools | undefined;
    const dispatch = codeMode?.dispatch;
    if (!dispatch) throw new Error('Code mode is unavailable outside a tool-enabled turn.');
    return this.executeRun(codeMode, dispatch, record);
  }

  private async *executeRun(
    codeMode: CodeModeScopeWithTools,
    dispatch: NonNullable<CodeModeScopeWithTools['dispatch']>,
    record: Record<string, unknown>,
  ): AsyncGenerator<unknown, void, unknown> {
    const availableTools = await resolveAvailableTools(codeMode);
    yield* this.runner.run({
      code: String(record.code ?? ''),
      dispatch,
      availableTools,
      parentToolCallId: resolveParentToolCallId(record, codeMode),
      abortSignal: isAbortSignal(record.signal) ? record.signal : undefined,
      timeoutMs: typeof record.timeoutMs === 'number' ? record.timeoutMs : undefined,
    });
  }
}

async function resolveAvailableTools(codeMode: CodeModeScopeWithTools): Promise<string[] | undefined> {
  return codeMode.listTools ? await codeMode.listTools() : undefined;
}

function resolveParentToolCallId(record: Record<string, unknown>, codeMode: CodeModeScopeWithTools): string | undefined {
  return typeof record.parentToolCallId === 'string' ? record.parentToolCallId : (codeMode.parentToolCallId ?? undefined);
}

function isAbortSignal(value: unknown): value is AbortSignal {
  return (
    !!value && typeof value === 'object' && typeof (value as AbortSignal).aborted === 'boolean' && typeof (value as AbortSignal).addEventListener === 'function'
  );
}
