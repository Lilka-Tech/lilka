import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionModelContract } from '../../domain/contracts/decision-model.contract';
import {
  DECISION_DOMAIN_TOOL_ROUTING,
  type DecisionQuestion,
  type DecisionRequest,
  type DecisionResult,
  type DecisionSelection,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
  type RoutingAction,
} from '../../domain/types/decision.types';

const DEFAULT_SYSTEM_ONE_URL = 'https://api.typesafe.ai/v1/systemone';
const DEFAULT_TIMEOUT_MS = 2_000;
const ROUTING_ACTION_QUESTION_ID = 'routing_action';
const TOOL_CHOICE_QUESTION_ID = 'tool_choice';
const CLOSED_ARG_QUESTION_PREFIX = 'arg:';

type JevChoiceAnswer = {
  choice?: string;
  probabilities?: Record<string, number>;
  confidence?: number;
};

type JevSystemOneResponse = {
  model?: string;
  answers?: Record<string, JevChoiceAnswer>;
};

function isMalformedSystemOneResponse(payload: unknown): payload is null | undefined {
  if (payload === null || payload === undefined || typeof payload !== 'object') return true;
  const answers = (payload as JevSystemOneResponse).answers;
  return answers !== undefined && (typeof answers !== 'object' || answers === null || Array.isArray(answers));
}

@Injectable()
export class JevDecisionModelAdapter extends DecisionModelContract {
  capabilities(): { confidence: boolean } {
    return { confidence: true };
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
    const apiKey = request.apiKey ?? process.env.TYPESAFE_API_KEY;
    if (!apiKey) {
      throw new Error('jev_api_key_missing');
    }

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
        response = await fetch(DEFAULT_SYSTEM_ONE_URL, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch (error) {
        if (request.abortSignal?.aborted) throw new Error('decision_aborted');
        if (controller.signal.aborted) throw new Error('jev_timeout');
        throw error;
      }

      if (!response.ok) {
        throw new Error(`jev_http_${response.status}`);
      }

      const payload = (await response.json()) as unknown;
      if (isMalformedSystemOneResponse(payload)) {
        throw new Error('jev_malformed_response');
      }

      return this.normalizeResponse(request, payload as JevSystemOneResponse, Date.now() - started);
    } finally {
      clearTimeout(timeout);
      request.abortSignal?.removeEventListener('abort', abort);
    }
  }

  /**
   * Maps candidate questions — including speculative conditional branches — to the
   * TypeSafe System One request shape, so multiple domains' worth of questions (e.g.
   * `tool_choice` and per-tool `arg:<name>` closed-argument questions) can be evaluated
   * by the backend in a single request (jev-ultrafast speculative fan-out pattern).
   */
  private toJevQuestions(questions: DecisionQuestion[]): Record<string, unknown> {
    const mapped: Record<string, unknown> = {};
    for (const question of questions) {
      mapped[question.id] = {
        type: 'choice',
        instruction: question.instruction,
        options: question.options.map((option) => ({
          id: option.id,
          description: option.label,
        })),
        speculative: question.speculative ?? false,
        parentQuestionId: question.parentQuestionId,
        parentOptionId: question.parentOptionId,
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
  private normalizeResponse(request: DecisionRequest, payload: JevSystemOneResponse, durationMs: number): DecisionResult {
    const selections: DecisionSelection[] = [];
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
      if (!answer?.choice) continue;

      const option = question.options.find((item) => item.id === answer.choice);
      resolvedChoiceByQuestionId.set(question.id, answer.choice);
      selections.push({
        questionId: question.id,
        candidateId: answer.choice,
        label: option?.label ?? answer.choice,
        probability: answer.probabilities?.[answer.choice],
      });

      const answerConfidence = answer.confidence ?? answer.probabilities?.[answer.choice];
      confidence = Math.min(confidence ?? 1, answerConfidence ?? 0);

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
      routingAction = ROUTING_ACTION_SYSTEM_2;
      this.logger.warn('Jev response missing routing_action; defaulting to SYSTEM_2');
    }

    return {
      domain: request.domain,
      selections,
      routingAction,
      selectedToolName,
      closedArgs: Object.keys(closedArgs).length > 0 ? closedArgs : undefined,
      confidence,
      backend: DecisionBackendKind.JEV,
      durationMs,
      fanOutUsed,
      raw: payload as unknown as Record<string, unknown>,
    };
  }
}
