import { Injectable } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';

/** Per-generation-run counters consumed by lifecycle hooks (e.g. session_end improvement gates). */
@Injectable()
export class GenerationRunHookDiagnosticsService {
  private readonly toolErrorCount = new Map<string, number>();

  recordToolError(runId: string | UUID): void {
    this.toolErrorCount.set(String(runId), (this.toolErrorCount.get(String(runId)) ?? 0) + 1);
  }

  toolErrors(runId: string | UUID): number {
    return this.toolErrorCount.get(String(runId)) ?? 0;
  }

  clear(runId: string | UUID): void {
    this.toolErrorCount.delete(String(runId));
  }
}
