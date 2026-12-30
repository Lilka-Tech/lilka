import type { StationHarness } from '@/server/shared/types/agency.type';

export interface DotAgentsMemoryRuntimeInput {
  eventName: string;
  stationHarness?: Pick<StationHarness, 'userMemory' | 'projectMemory'>;
  projectId?: string | null;
  conversationId?: string | null;
  runId?: string | null;
  toolName?: string | null;
  toolInput?: Record<string, unknown> | null;
  state: Record<string, unknown>;
}

export interface DotAgentsDeferredTask {
  id: string;
  action: string;
  modelTier?: string;
  promptRef?: string;
  /** Prompt file content resolved from the scope hierarchy. */
  prompt?: string;
  outputs?: Record<string, string>;
}

export interface DotAgentsMemoryRuntimeOutput {
  state: Record<string, unknown>;
  toolInput?: Record<string, unknown>;
  deferredTasks: DotAgentsDeferredTask[];
}

/** Runtime for `.agents/hooks/memory.yaml`; implemented in the messages module. */
export interface DotAgentsMemoryRuntimeContract {
  run(input: DotAgentsMemoryRuntimeInput): Promise<DotAgentsMemoryRuntimeOutput>;
}

export interface DotAgentsMemoryTaskScope {
  user: string;
  project: string;
  agent: string;
}

/** Executes deferred `run_agent_task` entries; implemented in the messages module. */
export interface DotAgentsMemoryTaskExecutor {
  execute(
    tasks: DotAgentsDeferredTask[],
    event: { projectId?: string | null; conversationId?: string | null; runId?: string | null; operationId: string },
    scope: DotAgentsMemoryTaskScope,
    state: Record<string, unknown>,
  ): Promise<void>;
}
