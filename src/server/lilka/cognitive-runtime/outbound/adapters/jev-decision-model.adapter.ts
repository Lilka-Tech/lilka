import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import type { OperationalOutcome } from '@/server/shared/types/operational-result';
import { DecisionModelContract, type DecisionProviderCapabilities } from '../../domain/contracts/decision-model.contract';
import {
  choiceOptions,
  DECISION_DOMAIN_TOOL_ROUTING,
  type DecisionCandidate,
  type DecisionQuestion,
  type DecisionRequest,
  type DecisionResult,
  type DecisionSelection,
  ROUTING_ACTION_INVOKE_TOOL,
  type RoutingAction,
} from '../../domain/types/decision.types';

const DEFAULT_SYSTEM_ONE_URL = 'https://api.typesafe.ai/v1/systemone';
const DEFAULT_TIMEOUT_MS = 2_000;
const ROUTING_ACTION_QUESTION_ID = 'routing_action';
const TOOL_CHOICE_QUESTION_ID = 'tool_choice';
const CLOSED_ARG_QUESTION_PREFIX = 'arg:';
const SEMANTIC_METADATA_KEYS = ['description', 'summary', 'scope', 'kind', 'score'] as const;

type JevChoiceAnswer = {
  choice?: string;
  probabilities?: Record<string, number>;
  confidence?: number;
};

type JevSystemOneResponse = {
  model?: string;
  answers?: Record<string, JevChoiceAnswer>;
};

function transportError(backend: DecisionBackendKind, suffix: string): Error {
  return new Error(`${backend}_${suffix}`);
}

function resolveTransport(request: DecisionRequest): { backend: DecisionBackendKind; endpoint: string; apiKey?: string } {
  const backend = request.backendConfig?.backend === DecisionBackendKind.LAYA ? DecisionBackendKind.LAYA : DecisionBackendKind.JEV;
  const apiKey = request.apiKey ?? process.env.TYPESAFE_API_KEY;
  if (backend === DecisionBackendKind.JEV) {
    if (!apiKey) throw new Error('jev_api_key_missing');
    return { backend, endpoint: DEFAULT_SYSTEM_ONE_URL, apiKey };
  }

  const endpoint = String(request.backendConfig?.endpoint ?? '');
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error('laya_endpoint_invalid');
  }
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error('laya_endpoint_must_be_loopback');
  }
  return { backend, endpoint };
}

function isMalformedSystemOneResponse(payload: unknown): payload is null | undefined {
  if (payload === null || payload === undefined || typeof payload !== 'object') return true;
  const answers = (payload as JevSystemOneResponse).answers;
  return answers !== undefined && (typeof answers !== 'object' || answers === null || Array.isArray(answers));
}

function renderCandidateCriterion(option: DecisionCandidate): string {
  const details = SEMANTIC_METADATA_KEYS.flatMap((key) => {
    const value = option.metadata?.[key];
    return value === undefined || value === null || value === '' ? [] : [`${key}: ${String(value)}`];
  });
  return details.length > 0 ? `${option.label}. ${details.join('; ')}` : option.label;
}

@Injectable()
export class JevDecisionModelAdapter extends DecisionModelContract {
  capabilities(): DecisionProviderCapabilities {
    return {
      protocolVersion: 'systemone-v1',
      questionKinds: ['choice', 'score', 'noul'],
      maxBatchSize: 100,
      confidence: { supported: true, semantics: 'provider_reported' },
      speculativeFanOut: true,
    };
  }

  constructor(
    @InjectPinoLogger(JevDecisionModelAdapter.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  supportsSpeculativeFanOut(): boolean {
    return true;
  }

  async decide(request: DecisionRequest): Promise<DecisionResult> {
    const started = Date.now();
    const transport = resolveTransport(request);

    const body = {
      model: request.externalModelId ?? 'jev-latest',
      state: request.state,
      questions: this.toJevQuestions(request.space.questions),
    };

    const controller = new AbortController();
    const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const abort = () => controller.abort(request.abortSignal?.reason);
    request.abortSignal?.addEventListener('abort', abort, { once: true });
    if (request.abortSignal?.aborted) {
      clearTimeout(timeout);
      request.abortSignal?.removeEventListener('abort', abort);
      throw new Error('decision_aborted');
    }

    try {
      let response: Response;
      try {
        response = await fetch(transport.endpoint, {
          method: 'POST',
          headers: {
            ...(transport.apiKey ? { authorization: `Bearer ${transport.apiKey}` } : {}),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch (error) {
        if (request.abortSignal?.aborted) throw new Error('decision_aborted');
        if (controller.signal.aborted) throw transportError(transport.backend, 'timeout');
        throw error;
      }

      if (!response.ok) {
        throw transportError(transport.backend, `http_${response.status}`);
      }

      const payload = (await response.json()) as unknown;
      if (isMalformedSystemOneResponse(payload)) {
        throw transportError(transport.backend, 'malformed_response');
      }

      return this.normalizeResponse(request, payload as JevSystemOneResponse, transport.backend, Date.now() - started);
    } finally {
      clearTimeout(timeout);
      request.abortSignal?.removeEventListener('abort', abort);
    }
  }

  /**
   * TypeSafe evaluates questions independently in parallel. Conditional relationships
   * are runtime metadata and are deliberately not sent as invented protocol fields.
   * Wire contract: https://docs.typesafe.ai/api (Choice: instructions + criteria).
   */
  private toJevQuestions(questions: DecisionQuestion[]): Record<string, unknown> {
    const mapped: Record<string, unknown> = {};
    for (const question of questions) {
      mapped[question.id] = {
        type: 'choice',
        instructions: question.instruction,
        criteria: Object.fromEntries(choiceOptions(question).map((option) => [option.id, renderCandidateCriterion(option)])),
      };
    }
    return mapped;
  }

  /**
   * Normalizes a (potentially multi-question, multi-domain) System One response.
   * Walks questions in dependency order — parents before speculative children — so
   * branches whose parent option was not the one actually materialized are discarded
   * (their probabilities are logged via `selections` telemetry only when accepted,
   * never acted upon; see spec "Speculative fan-out" discard semantics).
   */
  private normalizeResponse(request: DecisionRequest, payload: JevSystemOneResponse, backend: DecisionBackendKind, durationMs: number): DecisionResult {
    const selections: DecisionSelection[] = [];
    const outcomes: OperationalOutcome[] = [];
    const resolvedChoiceByQuestionId = new Map<string, string>();
    // Only questions whose parent lives in this same request can be judged "materialized
    // or not" here — a parent resolved by an earlier, separate decide() call (e.g. the
    // tool selected by the tool_routing domain, consumed by tool_args_closed's own space)
    // was already baked into that question's parentOptionId by the candidate builder.
    const questionIdsInThisSpace = new Set(request.space.questions.map((question) => question.id));
    const closedArgs: Record<string, unknown> = {};
    let routingAction: RoutingAction | undefined;
    let selectedToolName: string | undefined;
    let confidence: number | undefined;
    let fanOutUsed = false;

    for (const question of request.space.questions) {
      if (question.speculative) fanOutUsed = true;

      if (question.parentQuestionId && questionIdsInThisSpace.has(question.parentQuestionId)) {
        const parentChoice = resolvedChoiceByQuestionId.get(question.parentQuestionId);
        if (parentChoice !== question.parentOptionId) continue; // discard: parent branch not materialized
      }

      const answer = payload.answers?.[question.id];
      if (!answer?.choice) {
        outcomes.push({ kind: 'conclusion', id: question.id, status: 'abstained', reason: 'missing_answer' });
        continue;
      }

      const option = choiceOptions(question).find((item) => item.id === answer.choice);
      if (!option) {
        outcomes.push({ kind: 'conclusion', id: question.id, status: 'invalid', reason: 'candidate_not_in_space' });
        continue;
      }
      resolvedChoiceByQuestionId.set(question.id, answer.choice);
      selections.push({
        questionId: question.id,
        candidateId: answer.choice,
        label: option?.label ?? answer.choice,
        probability: answer.probabilities?.[answer.choice],
        ...(answer.confidence !== undefined ? { confidence: answer.confidence } : {}),
      });
      const probability = answer.probabilities?.[answer.choice];
      outcomes.push({
        kind: 'decision',
        id: question.id,
        evaluation: request.domain,
        selectedCandidateId: answer.choice,
        candidates: choiceOptions(question).map(({ id, label }) => ({ id, description: label })),
        criteria: question.instruction,
        measures: {
          ...(probability !== undefined
            ? { probability: { value: probability, meaning: 'exclusive_candidate_probability', alternatives: answer.probabilities } }
            : {}),
          ...(answer.confidence !== undefined ? { confidence: { value: answer.confidence, meaning: 'engine_reported_confidence' } } : {}),
        },
        evidence: [],
      });

      if (answer.confidence !== undefined) confidence = Math.min(confidence ?? 1, answer.confidence);

      if (question.id === ROUTING_ACTION_QUESTION_ID) {
        routingAction = answer.choice as RoutingAction;
      }
      if (question.id === TOOL_CHOICE_QUESTION_ID && routingAction === ROUTING_ACTION_INVOKE_TOOL) {
        selectedToolName = (option?.metadata?.toolName as string | undefined) ?? answer.choice.replace(/^tool:/, '');
      }
      if (question.id.startsWith(CLOSED_ARG_QUESTION_PREFIX) && option?.kind !== 'escalation') {
        const paramName = question.id.slice(CLOSED_ARG_QUESTION_PREFIX.length);
        closedArgs[paramName] = option?.metadata && 'value' in option.metadata ? option.metadata.value : answer.choice.replace(/^value:/, '');
      }
    }

    if (request.domain === DECISION_DOMAIN_TOOL_ROUTING && questionIdsInThisSpace.has(ROUTING_ACTION_QUESTION_ID) && !routingAction) {
      this.logger.warn('Jev response missing routing_action; execution requires a validated decision');
    }

    return {
      domain: request.domain,
      selections,
      routingAction,
      selectedToolName,
      closedArgs: Object.keys(closedArgs).length > 0 ? closedArgs : undefined,
      confidence,
      backend,
      durationMs,
      fanOutUsed,
      raw: payload as unknown as Record<string, unknown>,
      operationalResult: {
        version: 1,
        engine: { kind: 'decision', provider: backend, model: payload.model ?? request.externalModelId ?? 'jev-latest' },
        outcomes,
        durationMs,
      },
    };
  }
}
