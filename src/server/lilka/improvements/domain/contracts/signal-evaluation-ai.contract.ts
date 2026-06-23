export type SignalEvaluationConfig = {
  model: unknown;
  systemPrompt: string;
  temperature?: number | null;
  reasoningEffort?: number | null;
};

export type RunSignalEvaluationInput = {
  config: SignalEvaluationConfig;
  userPrompt: string;
  tools: unknown;
  maxSteps: number;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
};

export abstract class SignalEvaluationConfigContract {
  abstract query(): Promise<SignalEvaluationConfig | null>;
}

export abstract class SignalEvaluationAiContract {
  abstract run(input: RunSignalEvaluationInput): Promise<void>;
}
