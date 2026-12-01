import { Injectable, Logger, Optional } from '@nestjs/common';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { BuildMemoryContextUseCase } from '@/server/lilka/memories/domain/use-cases/build-memory-context.use-case';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import type { MemoryContextContract } from '../../domain/contracts/memory-context.contract';

@Injectable()
export class MemoryContextAdapter implements MemoryContextContract {
  private readonly logger = new Logger(MemoryContextAdapter.name);
  constructor(
    private readonly buildMemoryContextUseCase: BuildMemoryContextUseCase,
    @Optional() private readonly traces?: ExecutionTraceService,
  ) {}

  async buildContext(input: Parameters<MemoryContextContract['buildContext']>[0]): Promise<MemoryContextBundle> {
    input.abortSignal?.throwIfAborted();
    const context = await this.buildMemoryContextUseCase.execute(input);
    input.abortSignal?.throwIfAborted();
    if (input.traceId && context.warnings?.length && this.traces) {
      try {
        await this.traces.appendExecutionEvent(input.traceId, {
          type: 'memory.context.degraded',
          source: 'memory',
          status: 'degraded',
          payload: { summary: 'Memory context is incomplete; inspect warnings before relying on it.', warnings: context.warnings },
        });
      } catch {
        // Diagnostics must not turn a recoverable memory read into a failed answer.
        this.logger.warn('Unable to persist memory context degradation diagnostic');
      }
      input.abortSignal?.throwIfAborted();
    }
    return context;
  }
}
