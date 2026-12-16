import { type ProjectSystemOneSettings, resolveSystemOneEndpoint } from '@/server/shared/hooks/project-system-one-settings.schema';
import type {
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

function readAnswer(payload: unknown, questionId: string): Record<string, unknown> {
  if (!payload || typeof payload !== 'object') throw new Error('DOTAGENTS_DECISIONS_INVALID_RESPONSE');
  const record = payload as Record<string, unknown>;
  const answers = (record.answers ?? record.results ?? record.decisions) as Record<string, unknown> | undefined;
  const item = answers?.[questionId];
  if (!item || typeof item !== 'object') throw new Error('DOTAGENTS_DECISIONS_ANSWER_MISSING');
  return item as Record<string, unknown>;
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
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${input.apiKey.trim()}`,
        },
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
                  criteria: {
                    true: req.trueDescription || 'Yes',
                    false: req.falseDescription || 'No',
                  },
                },
              },
            };

      const raw = await requestJson(body, req.signal);
      const answer = readAnswer(raw, questionId);
      const probability = typeof answer.probability === 'number' ? answer.probability : typeof answer.value === 'boolean' ? (answer.value ? 1 : 0) : 0.5;
      const value = typeof answer.value === 'boolean' ? answer.value : probability >= 0.5;
      return {
        value,
        probability,
        ...(typeof answer.confidence === 'number' ? { confidence: answer.confidence } : {}),
      };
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
      const offered = new Set(req.options.map((opt) => opt.id));
      const probsRaw = answer.probabilities && typeof answer.probabilities === 'object' ? (answer.probabilities as Record<string, unknown>) : undefined;
      const probabilities: Partial<Record<TOptions[number]['id'], number>> = {};
      if (probsRaw) {
        for (const [key, val] of Object.entries(probsRaw)) {
          if (offered.has(key) && typeof val === 'number' && Number.isFinite(val)) {
            probabilities[key as TOptions[number]['id']] = val;
          }
        }
      }
      const explicitChoice = typeof answer.choice === 'string' && offered.has(answer.choice) ? (answer.choice as TOptions[number]['id']) : null;
      let selectedId = explicitChoice;
      if (!selectedId && Object.keys(probabilities).length > 0) {
        let bestId: TOptions[number]['id'] | null = null;
        let bestProb = -1;
        for (const option of req.options) {
          const prob = probabilities[option.id as TOptions[number]['id']];
          if (typeof prob === 'number' && prob > bestProb) {
            bestProb = prob;
            bestId = option.id as TOptions[number]['id'];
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
    },
  };
}
