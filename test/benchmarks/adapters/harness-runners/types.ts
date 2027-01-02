import type { CanonicalSelfAuthoring } from '../../suites/stateful/runner';

export interface HarnessInvocation {
  command: string[];
  env: Record<string, string>;
  traceOutPath?: string;
}

export interface HarnessInvocationParams {
  harness: string;
  model: string;
  apiKey: string;
  bridgeUrl: string;
  repoDir: string;
  harnessHome: string;
  traceOutPath: string;
  timeoutMs: number;
  prompt: string;
  env?: NodeJS.ProcessEnv;
}

export interface SpawnOutcome {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  startedAtMs: number;
  durationMs: number;
}

export interface ParsedHarnessMetrics {
  agentClaimedSuccess: boolean;
  bootMs: number;
  llmWaitMs: number;
  toolExecMs: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  firstTurnInputTokens: number;
  modelCallCount: number;
  toolCallCount: number;
  toolErrorCount: number;
  hookMutationCount: number;
  retryCount: number;
  reworkCount: number;
  errorCategories: Record<string, number>;
  selfAuthoring: CanonicalSelfAuthoring;
  error: string | null;
}

export interface HarnessBinaryCheck {
  harness: string;
  binary: string;
  available: boolean;
  installHint: string;
}

export const EMPTY_SELF_AUTHORING: CanonicalSelfAuthoring = {
  created: [],
  modified: [],
  invokedCreatedTools: [],
  triggeredCreatedHooks: [],
};
