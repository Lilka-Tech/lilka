import { type ProjectSystemOneSettings, resolveSystemOneEndpoint } from '@/server/shared/hooks/project-system-one-settings.schema';
import type {
  DotAgentsBatchAnswer,
  DotAgentsBatchDecisionInput,
  DotAgentsBatchQuestion,
  DotAgentsChoiceDecisionInput,
  DotAgentsChoiceDecisionResult,
  DotAgentsDecisionOption,
  DotAgentsDecisionsClient,
  DotAgentsPredicateDecisionInput,
  DotAgentsPredicateDecisionResult,
  DotAgentsScoreDecisionInput,
  DotAgentsScoreDecisionResult,
} from '@/shared/dotagents-sdk';

export interface CreateDotAgentsDecisionsClientInput {
  readonly settings: ProjectSystemOneSettings;
  readonly apiKey: string;
  readonly fetchImpl?: typeof fetch;
  readonly defaultSignal?: AbortSignal;
}

function combineSignal(timeoutMs: number, ...signals: Array<AbortSignal | undefined>): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('DOTAGENTS_DECISIONS_TIMEOUT')), timeoutMs);
  const listeners: Array<{ signal: AbortSignal; handler: () => void }> = [];
  for (const external of signals) {
    if (!external) continue;
    if (external.aborted) {
      controller.abort(external.reason);
      break;
    }
    const handler = () => controller.abort(external.reason);
    external.addEventListener('abort', handler, { once: true });
    listeners.push({ signal: external, handler });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      for (const { signal, handler } of listeners) signal.removeEventListener('abort', handler);
    },
  };
}

function readAnswerOptional(payload: unknown, questionId: string): Record<string, unknown> | null {
  if (!payload || typeof payload !== 'object') throw new Error('DOTAGENTS_DECISIONS_INVALID_RESPONSE');
  const record = payload as Record<string, unknown>;
  const answers = (record.answers ?? record.results ?? record.decisions) as Record<string, unknown> | undefined;
  const item = answers?.[questionId];
  if (item === null || item === undefined) return null;
  if (typeof item !== 'object') throw new Error('DOTAGENTS_DECISIONS_INVALID_RESPONSE');
  return item as Record<string, unknown>;
}

function readAnswer(payload: unknown, questionId: string): Record<string, unknown> {
  const item = readAnswerOptional(payload, questionId);
  if (!item) throw new Error('DOTAGENTS_DECISIONS_ANSWER_MISSING');
  return item;
}

function decodePredicateAnswer(answer: Record<string, unknown>): DotAgentsPredicateDecisionResult {
  const probability =
    typeof answer.noul === 'number'
      ? answer.noul
      : typeof answer.probability === 'number'
        ? answer.probability
        : typeof answer.value === 'boolean'
          ? answer.value
            ? 1
            : 0
          : 0.5;
  const value = typeof answer.value === 'boolean' ? answer.value : probability >= 0.5;
  return {
    value,
    probability,
    ...(typeof answer.confidence === 'number' ? { confidence: answer.confidence } : {}),
  };
}

function decodeChoiceAnswer<TId extends string>(
  answer: Record<string, unknown>,
  options: readonly DotAgentsDecisionOption[],
): DotAgentsChoiceDecisionResult<TId> {
  const offered = new Set(options.map((opt) => opt.id));
  const probsRaw = answer.probabilities && typeof answer.probabilities === 'object' ? (answer.probabilities as Record<string, unknown>) : undefined;
  const probabilities: Partial<Record<TId, number>> = {};
  if (probsRaw) {
    for (const [key, val] of Object.entries(probsRaw)) {
      if (offered.has(key) && typeof val === 'number' && Number.isFinite(val)) {
        probabilities[key as TId] = val;
      }
    }
  }
  const explicitChoice = typeof answer.choice === 'string' && offered.has(answer.choice) ? (answer.choice as TId) : null;
  let selectedId = explicitChoice;
  if (!selectedId && Object.keys(probabilities).length > 0) {
    let bestId: TId | null = null;
    let bestProb = -1;
    for (const option of options) {
      const prob = probabilities[option.id as TId];
      if (typeof prob === 'number' && prob > bestProb) {
        bestProb = prob;
        bestId = option.id as TId;
      }
    }
    selectedId = bestId;
  }
  return {
    selectedId,
    abstained: selectedId === null,
    ...(typeof answer.confidence === 'number' ? { confidence: answer.confidence } : {}),
    ...(Object.keys(probabilities).length > 0 ? { probabilities } : {}),
  };
}

function decodeScoreAnswer(answer: Record<string, unknown>): DotAgentsScoreDecisionResult {
  const expected = typeof answer.score === 'number' && Number.isFinite(answer.score) ? answer.score : 0;
  const probsRaw = answer.probabilities && typeof answer.probabilities === 'object' ? (answer.probabilities as Record<string, unknown>) : {};
  const probabilities: Record<string, number> = {};
  for (const [key, val] of Object.entries(probsRaw)) {
    if (typeof val === 'number' && Number.isFinite(val)) probabilities[key] = val;
  }
  return {
    expected,
    ...(typeof answer.confidence === 'number' ? { confidence: answer.confidence } : {}),
    probabilities,
  };
}

function encodeOpenAiBatchQuestion(question: DotAgentsBatchQuestion): Record<string, unknown> {
  if (question.kind === 'choice') {
    return {
      type: 'choice',
      name: question.id,
      instructions: question.prompt,
      options: Object.fromEntries(question.options.map((opt) => [opt.id, opt.description])),
    };
  }
  if (question.kind === 'predicate') {
    return {
      type: 'predicate',
      name: question.id,
      instructions: question.prompt,
      ...(question.trueDescription ? { true_description: question.trueDescription } : {}),
      ...(question.falseDescription ? { false_description: question.falseDescription } : {}),
    };
  }
  return {
    type: 'score',
    name: question.id,
    instructions: question.prompt,
    criteria: question.legend.map((level) => level.label),
  };
}

function encodeSystemOneBatchQuestion(question: DotAgentsBatchQuestion): Record<string, unknown> {
  if (question.kind === 'choice') {
    return {
      type: 'choice',
      instructions: question.prompt,
      criteria: Object.fromEntries(question.options.map((opt) => [opt.id, opt.description])),
    };
  }
  if (question.kind === 'predicate') {
    const hasCustomCriteria = Boolean(question.trueDescription || question.falseDescription);
    return {
      type: 'noul',
      instructions: question.prompt,
      ...(hasCustomCriteria
        ? {
            criteria: {
              true: question.trueDescription || 'yes, the statement holds',
              false: question.falseDescription || 'no, the statement does not hold',
            },
          }
        : {}),
    };
  }
  return {
    type: 'score',
    instructions: question.prompt,
    criteria: question.legend.map((level) => level.label),
  };
}

/**
 * Builds an optional `DotAgentsDecisionsClient` backed by the project's
 * configured System 1 / Decisions API (`openai-decisions`, `typesafe-systemone`,
 * or `openai-compat`).
 */
export function createDotAgentsDecisionsClient(input: CreateDotAgentsDecisionsClientInput): DotAgentsDecisionsClient {
  const endpoint = resolveSystemOneEndpoint(input.settings);
  const fetchFn = input.fetchImpl ?? fetch;

  async function requestJson(body: Record<string, unknown>, callSignal?: AbortSignal): Promise<unknown> {
    const { signal, cleanup } = combineSignal(input.settings.timeoutMs, callSignal, input.defaultSignal);
    try {
      const trimmedKey = input.apiKey.trim();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (trimmedKey && trimmedKey !== 'local') {
        headers.Authorization = `Bearer ${trimmedKey}`;
      }
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      });
      if (!response.ok) {
        throw new Error(`DOTAGENTS_DECISIONS_HTTP_${response.status}`);
      }
      return await response.json();
    } finally {
      cleanup();
    }
  }

  return {
    async predicate(req: DotAgentsPredicateDecisionInput): Promise<DotAgentsPredicateDecisionResult> {
      const questionId = 'q';
      const body =
        input.settings.provider === 'openai-decisions'
          ? {
              model: input.settings.model,
              input: req.state,
              questions: [
                {
                  type: 'predicate',
                  name: questionId,
                  instructions: req.prompt,
                  ...(req.trueDescription ? { true_description: req.trueDescription } : {}),
                  ...(req.falseDescription ? { false_description: req.falseDescription } : {}),
                },
              ],
            }
          : {
              model: input.settings.model,
              state: req.state,
              questions: {
                [questionId]: {
                  type: 'noul',
                  instructions: req.prompt,
                  ...(req.trueDescription || req.falseDescription
                    ? {
                        criteria: {
                          true: req.trueDescription || 'yes, the statement holds',
                          false: req.falseDescription || 'no, the statement does not hold',
                        },
                      }
                    : {}),
                },
              },
            };

      const raw = await requestJson(body, req.signal);
      const answer = readAnswer(raw, questionId);
      return decodePredicateAnswer(answer);
    },

    async choice<const TOptions extends readonly DotAgentsDecisionOption[]>(
      req: DotAgentsChoiceDecisionInput<TOptions>,
    ): Promise<DotAgentsChoiceDecisionResult<TOptions[number]['id']>> {
      const questionId = 'q';
      const criteria = Object.fromEntries(req.options.map((opt) => [opt.id, opt.description]));
      const body =
        input.settings.provider === 'openai-decisions'
          ? {
              model: input.settings.model,
              input: req.state,
              questions: [{ type: 'choice', name: questionId, instructions: req.prompt, options: criteria }],
            }
          : {
              model: input.settings.model,
              state: req.state,
              questions: { [questionId]: { type: 'choice', instructions: req.prompt, criteria } },
            };

      const raw = await requestJson(body, req.signal);
      const answer = readAnswer(raw, questionId);
      return decodeChoiceAnswer<TOptions[number]['id']>(answer, req.options);
    },

    async score(req: DotAgentsScoreDecisionInput): Promise<DotAgentsScoreDecisionResult> {
      const questionId = 'q';
      const labels = req.legend.map((level) => level.label);
      const body =
        input.settings.provider === 'openai-decisions'
          ? {
              model: input.settings.model,
              input: req.state,
              questions: [{ type: 'score', name: questionId, instructions: req.prompt, criteria: labels }],
            }
          : {
              model: input.settings.model,
              state: req.state,
              questions: { [questionId]: { type: 'score', instructions: req.prompt, criteria: labels } },
            };

      const raw = await requestJson(body, req.signal);
      const answer = readAnswer(raw, questionId);
      return decodeScoreAnswer(answer);
    },

    async askMany(req: DotAgentsBatchDecisionInput): Promise<Record<string, DotAgentsBatchAnswer>> {
      if (req.questions.length === 0) return {};
      const body =
        input.settings.provider === 'openai-decisions'
          ? {
              model: input.settings.model,
              input: req.state,
              questions: req.questions.map((question) => encodeOpenAiBatchQuestion(question)),
            }
          : {
              model: input.settings.model,
              state: req.state,
              questions: Object.fromEntries(req.questions.map((question) => [question.id, encodeSystemOneBatchQuestion(question)])),
            };

      const raw = await requestJson(body, req.signal);
      const out: Record<string, DotAgentsBatchAnswer> = {};
      for (const question of req.questions) {
        const answer = readAnswerOptional(raw, question.id);
        if (!answer) {
          out[question.id] = { kind: 'abstain' };
          continue;
        }
        if (question.kind === 'choice') {
          out[question.id] = { kind: 'choice', ...decodeChoiceAnswer<string>(answer, question.options) };
        } else if (question.kind === 'predicate') {
          out[question.id] = { kind: 'predicate', ...decodePredicateAnswer(answer) };
        } else {
          out[question.id] = { kind: 'score', ...decodeScoreAnswer(answer) };
        }
      }
      return out;
    },
  };
}
