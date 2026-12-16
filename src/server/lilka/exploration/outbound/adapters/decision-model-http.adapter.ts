import { Injectable } from '@nestjs/common';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';
import { withClosedModelSelection } from '@/server/shared/modules/ai/closed-model-selection';
import { providerFetch } from '@/server/shared/modules/ai/provider-fetch';
import type { DecisionAnswer } from '@/server/shared/types/decision-graph';
import {
  DecisionClientContract,
  type ExplorationDecisionBatchResult,
  type ExplorationDecisionModelDescriptor,
  type ExplorationDecisionQuestion,
} from '../../domain/contracts/decision-client.contract';

const VALID_OPTION_ID = /^[A-Za-z0-9_.:-]{1,128}$/;

function isProbability(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function resolveDecisionEndpoint(model: ExplorationDecisionModelDescriptor): URL {
  const base = model.baseUrl.trim().replace(/\/+$/, '');
  if (!base) throw new Error(`DECISION_MODEL_ENDPOINT_MISSING:${model.name}`);
  const parsed = new URL(base);
  const normalizedBase = model.providerName === 'typesafe' && parsed.pathname === '/' ? `${base}/v1` : base;
  if (/\/(?:systemone|decisions)$/.test(normalizedBase)) return new URL(normalizedBase);
  return new URL(`${normalizedBase}/${model.wireFormat === 'openai-decisions' ? 'decisions' : 'systemone'}`);
}

function encodeSystemOneChoice(question: Extract<ExplorationDecisionQuestion, { kind: 'choice' }>): Record<string, unknown> {
  if (question.options.length < 1 || question.options.length > 255) {
    throw new Error(`DECISION_CHOICE_OPTION_COUNT_INVALID:${question.id}:${question.options.length}`);
  }
  const criteria: Record<string, string> = {};
  for (const opt of question.options) {
    if (!VALID_OPTION_ID.test(opt.id) || !opt.description.trim() || Object.hasOwn(criteria, opt.id)) {
      throw new Error(`DECISION_CHOICE_OPTION_INVALID:${question.id}:${opt.id}`);
    }
    criteria[opt.id] = opt.description;
  }
  return { type: 'choice', instructions: question.prompt, criteria };
}

function encodeSystemOneQuestion(question: ExplorationDecisionQuestion): Record<string, unknown> {
  if (question.kind === 'choice') return encodeSystemOneChoice(question);
  if (question.kind === 'noul') {
    return {
      type: 'noul',
      instructions: question.prompt,
      criteria: { true: question.trueDescription || 'Yes', false: question.falseDescription || 'No' },
    };
  }
  return { type: 'score', instructions: question.prompt, criteria: question.legend.map((level) => level.label) };
}

function encodeOpenAiDecisionQuestion(question: ExplorationDecisionQuestion): Record<string, unknown> {
  if (question.kind === 'choice') {
    return {
      type: 'choice',
      name: question.id,
      instructions: question.prompt,
      options: Object.fromEntries(question.options.map((opt) => [opt.id, opt.description])),
    };
  }
  if (question.kind === 'noul') {
    return {
      type: 'predicate',
      name: question.id,
      instructions: question.prompt,
      ...(question.trueDescription ? { true_description: question.trueDescription } : {}),
      ...(question.falseDescription ? { false_description: question.falseDescription } : {}),
    };
  }
  return { type: 'score', name: question.id, instructions: question.prompt, criteria: question.legend.map((level) => level.label) };
}

function decodeNoulAnswer(raw: Record<string, unknown>): DecisionAnswer {
  const prob =
    typeof raw.noul === 'number'
      ? raw.noul
      : typeof raw.probability === 'number'
        ? raw.probability
        : typeof raw.value === 'boolean'
          ? Number(raw.value)
          : undefined;
  return isProbability(prob) ? { kind: 'noul', probabilityTrue: prob } : { kind: 'abstain' };
}

function extractValidProbabilities(raw: unknown, allowed?: ReadonlySet<string>): Record<string, number> {
  const rec = asRecord(raw);
  if (!rec) return {};
  const out: Record<string, number> = {};
  for (const [key, val] of Object.entries(rec)) {
    if ((!allowed || allowed.has(key)) && isProbability(val)) out[key] = val;
  }
  return out;
}

function pickArgmaxId(offeredIds: readonly string[], probabilities: Record<string, number>): string | undefined {
  let bestId: string | undefined;
  let bestProb = -1;
  for (const id of offeredIds) {
    const val = probabilities[id];
    if (typeof val === 'number' && val > bestProb) {
      bestProb = val;
      bestId = id;
    }
  }
  return bestId;
}

function decodeChoiceAnswer(raw: Record<string, unknown>, question: Extract<ExplorationDecisionQuestion, { kind: 'choice' }>): DecisionAnswer {
  const offeredIds = question.options.map((opt) => opt.id);
  const offeredSet = new Set(offeredIds);
  const probabilities = extractValidProbabilities(raw.probabilities, offeredSet);
  const explicit = typeof raw.choice === 'string' && offeredSet.has(raw.choice) ? raw.choice : undefined;
  const selectedId = explicit ?? pickArgmaxId(offeredIds, probabilities);
  if (!selectedId) return { kind: 'abstain' };
  return {
    kind: 'choice',
    selectedId,
    ...(isProbability(raw.confidence) ? { confidence: raw.confidence } : {}),
    ...(Object.keys(probabilities).length > 0 ? { probabilities } : {}),
  };
}

function decodeScoreAnswer(raw: Record<string, unknown>, question: Extract<ExplorationDecisionQuestion, { kind: 'score' }>): DecisionAnswer {
  const score = typeof raw.score === 'number' && Number.isFinite(raw.score) ? raw.score : undefined;
  if (score === undefined || score < 0 || score > question.legend.length - 1) return { kind: 'abstain' };
  return {
    kind: 'score',
    expected: score,
    ...(isProbability(raw.confidence) ? { confidence: raw.confidence } : {}),
    probabilities: extractValidProbabilities(raw.probabilities),
  };
}

function decodeAnswer(raw: Record<string, unknown> | null, question: ExplorationDecisionQuestion): DecisionAnswer {
  if (!raw) return { kind: 'abstain' };
  if (question.kind === 'noul') return decodeNoulAnswer(raw);
  if (question.kind === 'choice') return decodeChoiceAnswer(raw, question);
  return decodeScoreAnswer(raw, question);
}

function boundQuestionOptions(questions: readonly ExplorationDecisionQuestion[], contextWindow?: number | null): ExplorationDecisionQuestion[] {
  const cap = contextWindow && contextWindow <= 8_192 ? 240 : 900;
  return questions.map((question) =>
    question.kind !== 'choice'
      ? question
      : {
          ...question,
          options: question.options.map((option) => ({
            ...option,
            description: option.description.length > cap ? `${option.description.slice(0, cap - 3)}...` : option.description,
          })),
        },
  );
}

function applyModelAuth(model: ExplorationDecisionModelDescriptor, url: URL): { headers: Record<string, string>; bodyFields: Record<string, string> } {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const bodyFields: Record<string, string> = {};
  if (model.apiKey?.trim()) headers.Authorization = `Bearer ${model.apiKey.trim()}`;
  for (const field of model.authFields ?? []) {
    if (!field.value?.trim()) continue;
    const value = `${field.prefix ?? ''}${field.value}`;
    if (field.target === AuthFieldTarget.HEADER) headers[field.name] = value;
    else if (field.target === AuthFieldTarget.QUERY) url.searchParams.set(field.name, value);
    else if (field.target === AuthFieldTarget.BODY) bodyFields[field.name] = value;
  }
  return { headers, bodyFields };
}

function serializeRequestPayload(
  model: ExplorationDecisionModelDescriptor,
  state: Record<string, unknown>,
  questions: readonly ExplorationDecisionQuestion[],
  bodyFields: Record<string, string>,
): string {
  const bounded = boundQuestionOptions(questions, model.contextWindow);
  const body =
    model.wireFormat === 'openai-decisions'
      ? { ...bodyFields, model: model.name, input: state, questions: bounded.map(encodeOpenAiDecisionQuestion) }
      : { ...bodyFields, model: model.name, state, questions: Object.fromEntries(bounded.map((q) => [q.id, encodeSystemOneQuestion(q)])) };
  const serialized = JSON.stringify(body);
  if (serialized.length > 512_000) throw new Error(`DECISION_EXPLORATION_PAYLOAD_TOO_LARGE:${model.name}`);
  return serialized;
}

function assertStateFitsContextWindow(model: ExplorationDecisionModelDescriptor, state: Record<string, unknown>): void {
  if (!model.contextWindow || model.contextWindow <= 0) return;
  if (Math.ceil(JSON.stringify(state).length / 2.4) + 128 > model.contextWindow) {
    throw new Error(`DECISION_EXPLORATION_CONTEXT_BUDGET_EXCEEDED:${model.name}`);
  }
}

function extractRawAnswers(payload: Record<string, unknown> | undefined): Record<string, unknown> {
  return (payload?.answers ?? payload?.results ?? payload?.decisions ?? {}) as Record<string, unknown>;
}

/**
 * HTTP transport adapter for System 1 decision models (JEV / TypeSafe / OpenAI Decisions / Laya).
 */
@Injectable()
export class DecisionModelHttpAdapter extends DecisionClientContract {
  async askMany(input: {
    readonly model: ExplorationDecisionModelDescriptor;
    readonly state: Record<string, unknown>;
    readonly questions: readonly ExplorationDecisionQuestion[];
    readonly signal?: AbortSignal;
  }): Promise<ExplorationDecisionBatchResult> {
    if (input.questions.length === 0) return { answers: {}, durationMs: 0 };
    const startedAt = Date.now();
    const { model, state, questions, signal } = input;
    assertStateFitsContextWindow(model, state);

    const url = resolveDecisionEndpoint(model);
    const { headers, bodyFields } = applyModelAuth(model, url);
    const serializedBody = serializeRequestPayload(model, state, questions, bodyFields);

    const payload = await withClosedModelSelection(async () => {
      const response = await providerFetch(url, { method: 'POST', signal, headers, body: serializedBody });
      if (!response.ok) throw new Error(`DECISION_EXPLORATION_HTTP_${response.status}`);
      return (await response.json()) as Record<string, unknown>;
    });

    const rawAnswers = extractRawAnswers(payload);
    const answers = Object.fromEntries(questions.map((q) => [q.id, decodeAnswer(asRecord(rawAnswers[q.id]), q)]));
    return { answers, durationMs: Date.now() - startedAt };
  }
}
