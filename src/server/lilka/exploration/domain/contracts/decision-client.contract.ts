import type { DecisionAnswer } from '@/server/shared/types/decision-graph';

export type ExplorationDecisionOption = {
  readonly id: string;
  readonly description: string;
};

export type ExplorationDecisionScoreLevel = {
  readonly id: string;
  readonly label: string;
  readonly value: number;
};

export type ExplorationDecisionQuestion =
  | {
      readonly kind: 'choice';
      readonly id: string;
      readonly prompt: string;
      readonly options: readonly ExplorationDecisionOption[];
    }
  | {
      readonly kind: 'noul';
      readonly id: string;
      readonly prompt: string;
      readonly trueDescription?: string;
      readonly falseDescription?: string;
    }
  | {
      readonly kind: 'score';
      readonly id: string;
      readonly prompt: string;
      readonly legend: readonly ExplorationDecisionScoreLevel[];
    };

export type ExplorationDecisionModelAuthField = {
  readonly name: string;
  readonly value: string;
  readonly target: string;
  readonly prefix?: string | null;
};

export type ExplorationDecisionModelDescriptor = {
  readonly id: string;
  readonly name: string;
  readonly providerName: string;
  readonly baseUrl: string;
  readonly apiKey?: string | null;
  readonly authFields?: readonly ExplorationDecisionModelAuthField[];
  readonly contextWindow?: number | null;
  readonly wireFormat?: 'typesafe-systemone' | 'openai-decisions';
};

export type ExplorationDecisionBatchResult = {
  readonly answers: Record<string, DecisionAnswer>;
  readonly durationMs: number;
};

export abstract class DecisionClientContract {
  abstract askMany(input: {
    readonly model: ExplorationDecisionModelDescriptor;
    readonly state: Record<string, unknown>;
    readonly questions: readonly ExplorationDecisionQuestion[];
    readonly signal?: AbortSignal;
  }): Promise<ExplorationDecisionBatchResult>;
}
