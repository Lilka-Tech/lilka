import { Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import type { QualityGateResultEvent, StepContextEvent } from '@/shared/stream-events';

export interface AgencyExecutionParams {
  agencyId: string;
  input: string;
  taskId?: string;
}

type ExecutionChunk =
  | TextStreamPart<ToolSet>
  | SubagentStreamEvent
  | StepContextEvent
  | QualityGateResultEvent;

export type AgencyExecutor = (
  params: AgencyExecutionParams,
) => AsyncGenerator<ExecutionChunk, string, unknown>;

@Injectable()
export class AgencyExecutionBridge {
  private executor: AgencyExecutor | null = null;

  register(executor: AgencyExecutor): void {
    this.executor = executor;
  }

  executeAgency(params: AgencyExecutionParams): AsyncGenerator<ExecutionChunk, string, unknown> {
    if (!this.executor) {
      throw new Error(
        'AgencyExecutionBridge: no executor registered. Ensure AgencyModule has been initialised.',
      );
    }
    return this.executor(params);
  }
}
