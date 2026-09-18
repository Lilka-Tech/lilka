import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionModelContract } from '../../domain/contracts/decision-model.contract';
import {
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

type JevChoiceAnswer = {
  choice?: string;
  probabilities?: Record<string, number>;
  confidence?: number;
};

type JevSystemOneResponse = {
  model?: string;
  answers?: Record<string, JevChoiceAnswer>;
};

@Injectable()
export class JevDecisionModelAdapter extends DecisionModelContract {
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
      state: {
        goal: request.state.goal ?? '',
        availableTools: request.state.availableTools,
        permissions: request.state.permissions,
      },
      questions: this.toJevQuestions(request.space.questions),
    };

    const controller = new AbortController();
    const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    if (request.abortSignal?.aborted) {
      clearTimeout(timeout);
      throw new Error('decision_aborted');
    }

    try {
      const response = await fetch(DEFAULT_SYSTEM_ONE_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`jev_http_${response.status}`);
      }

      const payload = (await response.json()) as JevSystemOneResponse;
      return this.normalizeResponse(request, payload, Date.now() - started);
    } finally {
      clearTimeout(timeout);
    }
  }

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
      };
    }
    return mapped;
  }

  private normalizeResponse(request: DecisionRequest, payload: JevSystemOneResponse, durationMs: number): DecisionResult {
    const selections: DecisionSelection[] = [];
    let routingAction: RoutingAction | undefined;
    let selectedToolName: string | undefined;
    let confidence: number | undefined;

    for (const question of request.space.questions) {
      const answer = payload.answers?.[question.id];
      if (!answer?.choice) continue;

      const option = question.options.find((item) => item.id === answer.choice);
      selections.push({
        questionId: question.id,
        candidateId: answer.choice,
        label: option?.label ?? answer.choice,
        probability: answer.probabilities?.[answer.choice],
      });

      if (question.id === 'routing_action') {
        routingAction = answer.choice as RoutingAction;
        confidence = answer.confidence;
      }
      if (question.id === 'tool_choice' && routingAction === ROUTING_ACTION_INVOKE_TOOL) {
        selectedToolName = (option?.metadata?.toolName as string | undefined) ?? answer.choice.replace(/^tool:/, '');
      }
    }

    if (!routingAction) {
      routingAction = ROUTING_ACTION_SYSTEM_2;
      this.logger.warn('Jev response missing routing_action; defaulting to SYSTEM_2');
    }

    return {
      domain: request.domain,
      selections,
      routingAction,
      selectedToolName,
      confidence,
      backend: DecisionBackendKind.JEV,
      durationMs,
      raw: payload as unknown as Record<string, unknown>,
    };
  }
}
