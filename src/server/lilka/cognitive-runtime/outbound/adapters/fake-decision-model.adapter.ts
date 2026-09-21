import { Injectable } from '@nestjs/common';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionModelContract, type DecisionProviderCapabilities } from '../../domain/contracts/decision-model.contract';
import {
  choiceOptions,
  type DecisionRequest,
  type DecisionResult,
  type DecisionSelection,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
  type RoutingAction,
} from '../../domain/types/decision.types';

type FakeDecisionConfig = {
  routingAction?: RoutingAction;
  toolName?: string;
  confidence?: number;
  delayMs?: number;
};

@Injectable()
export class FakeDecisionModelAdapter extends DecisionModelContract {
  capabilities(): DecisionProviderCapabilities {
    return {
      protocolVersion: 'fake-choice-v1',
      questionKinds: ['choice'],
      maxBatchSize: 100,
      confidence: { supported: true, semantics: 'fixture_probability' },
      speculativeFanOut: true,
    };
  }

  supportsSpeculativeFanOut(): boolean {
    return true;
  }

  async decide(request: DecisionRequest): Promise<DecisionResult> {
    const started = Date.now();
    const config = (request.backendConfig ?? {}) as FakeDecisionConfig;
    if (config.delayMs && config.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, config.delayMs));
    }

    const routingAction = config.routingAction ?? ROUTING_ACTION_SYSTEM_2;
    const selections: DecisionSelection[] = [
      {
        questionId: 'routing_action',
        candidateId: routingAction,
        label: routingAction,
        probability: config.confidence ?? 0.95,
      },
    ];

    let selectedToolName: string | undefined;
    if (routingAction === ROUTING_ACTION_INVOKE_TOOL) {
      const toolName =
        config.toolName ??
        request.state.availableTools[0]?.name ??
        (() => {
          const question = request.space.questions.find((item) => item.id === 'tool_choice');
          return question ? choiceOptions(question)[0]?.metadata?.toolName : undefined;
        })();
      if (toolName) {
        selectedToolName = toolName;
        selections.push({
          questionId: 'tool_choice',
          candidateId: `tool:${toolName}`,
          label: toolName,
          probability: config.confidence ?? 0.9,
        });
      }
    }

    return {
      domain: request.domain,
      selections,
      routingAction,
      selectedToolName,
      confidence: config.confidence ?? 0.9,
      backend: DecisionBackendKind.FAKE,
      durationMs: Date.now() - started,
    };
  }
}
