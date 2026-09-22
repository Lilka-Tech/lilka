import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import type { OperationalOutcome } from '@/server/shared/types/operational-result';
import { DecisionModelContract, type DecisionProviderCapabilities } from '../../domain/contracts/decision-model.contract';
import {
  choiceOptions,
  DECISION_DOMAIN_TOOL_ROUTING,
  type DecisionAnswer,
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

type JevAnswer = {
  type?: 'choice' | 'score' | 'noul';
  choice?: string;
  score?: number;
  legend?: Record<string, string>;
  noul?: number;
  probabilities?: Record<string, number>;
  confidence?: number;
};

type JevSystemOneResponse = {
  model?: string;
  answers?: Record<string, JevAnswer>;
};

function transportError(backend: DecisionBackendKind, suffix: string): Error {
  return new Error(`${backend}_${suffix}`);
}

function resolveTransport(request: DecisionRequest): {
  backend: DecisionBackendKind;
  endpoint: string;
  apiKey?: string;
} {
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

function validProbability(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function validateDistribution(distribution: unknown, expectedKeys: string[], allowPartial = false): asserts distribution is Record<string, number> {
  if (allowPartial && distribution === undefined) return;
  assertDistributionRecord(distribution);
  const entries = Object.entries(distribution);
  validateDistributionEntries(entries, expectedKeys, allowPartial);
}

function assertDistributionRecord(distribution: unknown): asserts distribution is Record<string, number> {
  if (!distribution || typeof distribution !== 'object' || Array.isArray(distribution)) throw new Error('decision_distribution_invalid');
}

function validateDistributionEntries(entries: Array<[string, number]>, expectedKeys: string[], allowPartial: boolean): void {
  if (!allowPartial && entries.length !== expectedKeys.length) throw new Error('decision_distribution_invalid');
  if (entries.some(([key, value]) => !expectedKeys.includes(key) || !validProbability(value))) throw new Error('decision_distribution_invalid');
  if (entries.length !== expectedKeys.length) return;
  const sum = entries.reduce((total, [, value]) => total + value, 0);
  if (Math.abs(sum - 1) > 0.02) throw new Error('decision_distribution_invalid');
}

function validateConfidence(confidence: unknown): asserts confidence is number | undefined {
  if (confidence !== undefined && !validProbability(confidence)) throw new Error('decision_confidence_invalid');
}

function validateLegacyChoiceProbabilities(distribution: unknown): asserts distribution is Record<string, number> | undefined {
  if (
    distribution !== undefined &&
    (!distribution || typeof distribution !== 'object' || Array.isArray(distribution) || Object.values(distribution).some((value) => !validProbability(value)))
  )
    throw new Error('decision_distribution_invalid');
}

function restoreAliases(response: JevSystemOneResponse, aliases: Map<string, Map<string, string>>): void {
  for (const [id, mapping] of aliases) {
    const answer = response.answers?.[id];
    if (!answer) continue;
    if (answer.choice) answer.choice = mapping.get(answer.choice) ?? answer.choice;
    if (answer.probabilities)
      answer.probabilities = Object.fromEntries(Object.entries(answer.probabilities).map(([key, value]) => [mapping.get(key) ?? key, value]));
  }
}

@Injectable()
export class JevDecisionModelAdapter extends DecisionModelContract {
  capabilities(): DecisionProviderCapabilities {
    return {
      protocolVersion: 'systemone-v1',
      questionKinds: ['choice', 'score', 'noul'],
      maxBatchSize: 100,
      maxContextTokens: null,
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

  decide(request: DecisionRequest): Promise<DecisionResult> {
    return Promise.resolve().then(() => {
      const started = Date.now();
      const transport = resolveTransport(request);
      const { body, aliases } = this.prepareWire(request, transport.backend);
      return this.send(request, transport, body, aliases, started);
    });
  }

  inspectRequest(request: DecisionRequest) {
    const backend = request.backendConfig?.backend === DecisionBackendKind.LAYA ? DecisionBackendKind.LAYA : DecisionBackendKind.JEV;
    const { body, aliases } = this.prepareWire(request, backend);
    return {
      wire: body,
      normalization: request.space.questions.map((question) => ({
        questionId: question.id,
        kind: question.kind,
        confidence: 'provider_reported_0_to_1',
        ...(question.kind === 'choice'
          ? {
              selectedId: 'answers[questionId].choice',
              probabilities: 'answers[questionId].probabilities mapped from wire aliases to candidate IDs',
              candidates: question.options.map(({ id }) => id),
              aliases: Object.fromEntries(aliases.get(question.id) ?? []),
            }
          : question.kind === 'score'
            ? {
                expected: 'sum(level.value * probability[index])',
                probabilities: 'answers[questionId].probabilities mapped from index to legend.id',
                legend: question.levels,
              }
            : { probabilityTrue: 'answers[questionId].noul', minimum: 0, maximum: 1 }),
      })),
    };
  }

  private prepareWire(request: DecisionRequest, backend: DecisionBackendKind) {
    const aliases = new Map<string, Map<string, string>>();
    const questions = this.toJevQuestions(request.space.questions);
    if (backend === DecisionBackendKind.LAYA) {
      for (const [id, question] of Object.entries(questions)) {
        if (question.type !== 'choice') continue;
        const criteria = question.criteria as Record<string, string>;
        if (!Object.keys(criteria).some((key) => key.length > 40)) continue;
        const mapping = new Map(Object.keys(criteria).map((key, index) => [`option_${index}`, key]));
        aliases.set(id, mapping);
        question.criteria = Object.fromEntries([...mapping].map(([alias, key]) => [alias, criteria[key]]));
      }
    }
    const body = {
      model: request.externalModelId ?? 'jev-latest',
      // Laya's encoder retains the first context tokens. Put semantics before IDs and schemas.
      state:
        backend === DecisionBackendKind.LAYA
          ? {
              goal: request.state.goal,
              observations: (request.state.artifacts ?? []).map((artifact) =>
                artifact.kind === 'observation' && 'ok' in artifact
                  ? {
                      result: artifact.output ?? artifact.error,
                      ok: artifact.ok,
                      source: artifact.source,
                    }
                  : artifact,
              ),
              constraints: request.state.constraints,
            }
          : request.state,
      questions,
    };
    return { body, aliases };
  }

  private async send(
    request: DecisionRequest,
    transport: ReturnType<typeof resolveTransport>,
    body: unknown,
    aliases: Map<string, Map<string, string>>,
    started: number,
  ): Promise<DecisionResult> {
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
      const response = await this.fetchResponse(request, transport, body, controller);

      if (!response.ok) {
        throw transportError(transport.backend, `http_${response.status}`);
      }

      const payload = (await response.json()) as unknown;
      if (isMalformedSystemOneResponse(payload)) {
        throw transportError(transport.backend, 'malformed_response');
      }

      const responsePayload = payload as JevSystemOneResponse;
      restoreAliases(responsePayload, aliases);
      return this.normalizeResponse(request, responsePayload, transport.backend, Date.now() - started);
    } finally {
      clearTimeout(timeout);
      request.abortSignal?.removeEventListener('abort', abort);
    }
  }

  private async fetchResponse(
    request: DecisionRequest,
    transport: ReturnType<typeof resolveTransport>,
    body: unknown,
    controller: AbortController,
  ): Promise<Response> {
    try {
      return await fetch(transport.endpoint, {
        method: 'POST',
        headers: { ...(transport.apiKey ? { authorization: `Bearer ${transport.apiKey}` } : {}), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      if (request.abortSignal?.aborted) throw new Error('decision_aborted');
      if (controller.signal.aborted) throw transportError(transport.backend, 'timeout');
      throw error;
    }
  }

  /**
   * TypeSafe evaluates questions independently in parallel. Conditional relationships
   * are runtime metadata and are deliberately not sent as invented protocol fields.
   * Wire contract: https://docs.typesafe.ai/api (Choice: instructions + criteria).
   */
  private toJevQuestions(questions: DecisionQuestion[]): Record<string, { type: string; instructions: string; criteria?: unknown }> {
    const mapped: Record<string, { type: string; instructions: string; criteria?: unknown }> = {};
    for (const question of questions) {
      if (question.kind === 'choice')
        mapped[question.id] = {
          type: 'choice',
          instructions: question.instruction,
          criteria: Object.fromEntries(question.options.map((option) => [option.id, renderCandidateCriterion(option)])),
        };
      else if (question.kind === 'score')
        mapped[question.id] = {
          type: 'score',
          instructions: question.instruction,
          criteria: question.levels.map((level) => level.label),
        };
      else
        mapped[question.id] = {
          type: 'noul',
          instructions: question.proposition,
          ...(question.criteria ? { criteria: question.criteria } : {}),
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
    const answers: DecisionAnswer[] = [];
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
      if (!answer) {
        outcomes.push({
          kind: 'conclusion',
          id: question.id,
          status: 'abstained',
          reason: 'missing_answer',
        });
        continue;
      }

      if (answer.type !== undefined && answer.type !== question.kind) throw new Error(`decision_answer_kind_mismatch:${question.id}`);
      validateConfidence(answer.confidence);
      if (question.kind === 'score') {
        const keys = question.levels.map((_, index) => String(index));
        validateDistribution(answer.probabilities, keys);
        if (typeof answer.score !== 'number' || !Number.isFinite(answer.score) || answer.score < 0 || answer.score > question.levels.length - 1)
          throw new Error(`decision_score_out_of_bounds:${question.id}`);
        const expectedIndex = question.levels.reduce((sum, _level, index) => sum + index * answer.probabilities![String(index)]!, 0);
        if (Math.abs(expectedIndex - answer.score) > 0.02) throw new Error(`decision_score_distribution_mismatch:${question.id}`);
        const expectedLegend = Object.fromEntries(question.levels.map((level, index) => [String(index), level.label]));
        if (JSON.stringify(answer.legend) !== JSON.stringify(expectedLegend)) throw new Error(`decision_score_legend_mismatch:${question.id}`);
        answers.push({
          questionId: question.id,
          kind: 'score',
          expected: question.levels.reduce((sum, level, index) => sum + level.value * answer.probabilities![String(index)]!, 0),
          legend: question.levels,
          probabilities: Object.fromEntries(question.levels.map((level, index) => [level.id, answer.probabilities![String(index)]!])),
          ...(answer.confidence !== undefined ? { confidence: answer.confidence } : {}),
        });
        if (answer.confidence !== undefined) confidence = Math.min(confidence ?? 1, answer.confidence);
        continue;
      }
      if (question.kind === 'noul') {
        if (!validProbability(answer.noul)) throw new Error(`decision_noul_out_of_bounds:${question.id}`);
        answers.push({
          questionId: question.id,
          kind: 'noul',
          probabilityTrue: answer.noul,
          ...(answer.confidence !== undefined ? { confidence: answer.confidence } : {}),
        });
        if (answer.confidence !== undefined) confidence = Math.min(confidence ?? 1, answer.confidence);
        continue;
      }

      if (!answer.choice) {
        outcomes.push({
          kind: 'conclusion',
          id: question.id,
          status: 'abstained',
          reason: 'missing_answer',
        });
        continue;
      }

      const option = question.options.find((item) => item.id === answer.choice);
      if (!option) {
        outcomes.push({
          kind: 'conclusion',
          id: question.id,
          status: 'invalid',
          reason: 'candidate_not_in_space',
        });
        continue;
      }
      resolvedChoiceByQuestionId.set(question.id, answer.choice);
      if (answer.type === 'choice')
        validateDistribution(
          answer.probabilities,
          question.options.map((item) => item.id),
        );
      else validateLegacyChoiceProbabilities(answer.probabilities);
      answers.push({
        questionId: question.id,
        kind: 'choice',
        selectedId: answer.choice,
        probabilities: answer.probabilities ?? {},
        ...(answer.confidence !== undefined ? { confidence: answer.confidence } : {}),
      });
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
        candidates: choiceOptions(question).map(({ id, label }) => ({
          id,
          description: label,
        })),
        criteria: question.instruction,
        measures: {
          ...(probability !== undefined
            ? {
                probability: {
                  value: probability,
                  meaning: 'exclusive_candidate_probability',
                  alternatives: answer.probabilities,
                },
              }
            : {}),
          ...(answer.confidence !== undefined
            ? {
                confidence: {
                  value: answer.confidence,
                  meaning: 'engine_reported_confidence',
                },
              }
            : {}),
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
      answers,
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
        engine: {
          kind: 'decision',
          provider: backend,
          model: payload.model ?? request.externalModelId ?? 'jev-latest',
        },
        outcomes,
        durationMs,
      },
    };
  }
}
