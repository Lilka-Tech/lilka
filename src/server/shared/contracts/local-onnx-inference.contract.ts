import type {
  DotAgentsBatchAnswer,
  DotAgentsBatchDecisionInput,
  DotAgentsChoiceDecisionResult,
  DotAgentsDecisionOption,
  DotAgentsPredicateDecisionInput,
  DotAgentsPredicateDecisionResult,
  DotAgentsScoreDecisionInput,
  DotAgentsScoreDecisionResult,
} from '@/shared/dotagents-sdk';

export interface LocalTranscriptionSegment {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface LocalTranscriptionOutput {
  readonly transcript: string;
  readonly language: string | null;
  readonly durationSeconds: number | null;
  readonly segments: LocalTranscriptionSegment[];
}

export interface LocalChoiceDecisionInput {
  readonly state: string | Record<string, unknown>;
  readonly prompt: string;
  readonly options: readonly DotAgentsDecisionOption[];
}

/**
 * Shared contract for on-device ONNX inference backed by `@huggingface/transformers`.
 * Kept in `src/server/shared` so `knowledge-labs`, `tools`, and `models` can consume it
 * without introducing cross-module imports or NestJS DI cycles.
 */
export abstract class LocalOnnxInferenceContract {
  abstract embed(modelId: string, texts: string[], mode?: 'query' | 'passage'): Promise<number[][]>;

  abstract transcribeWav(modelId: string, wavPath: string, language?: string): Promise<LocalTranscriptionOutput>;

  abstract decidePredicate(modelId: string, input: DotAgentsPredicateDecisionInput): Promise<DotAgentsPredicateDecisionResult>;

  abstract decideChoice<TId extends string>(modelId: string, input: LocalChoiceDecisionInput): Promise<DotAgentsChoiceDecisionResult<TId>>;

  abstract decideScore(modelId: string, input: DotAgentsScoreDecisionInput): Promise<DotAgentsScoreDecisionResult>;

  abstract decideBatch(modelId: string, input: DotAgentsBatchDecisionInput): Promise<Record<string, DotAgentsBatchAnswer>>;
}
