import { randomUUID } from 'node:crypto';
import type { ModuleRef } from '@nestjs/core';
import type { FinishReason, LanguageModelUsage, TextStreamPart, ToolSet } from 'ai';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveOperationUnsupportedError } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-operation-error';
import { resolveCognitivePolicy } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { hasDecisionCapabilities, isDecisionOnly } from '@/server/lilka/cognitive-runtime/domain/services/execution-strategy';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { withCognitivePolicy } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { assertSystem2Allowed, System1OnlyUnsupportedError, withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';
import type { CognitiveEngineRef } from '@/server/shared/types/cognitive-policy';
import type {
  AdvisorStreamEvent,
  AssistantGenerationResult,
  DomainLanguageModelUsage,
  MessageStreamChunk,
} from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { CognitiveContextSelectionContract } from '../../domain/contracts/cognitive-context-selection.contract';
import { KnowledgeContextContract, prepareKnowledgeContext } from '../../domain/contracts/knowledge-context.contract';
import { MemoryContextContract } from '../../domain/contracts/memory-context.contract';
import type { SubagentExecutionContext } from '../../domain/contracts/subagent-executor.contract';
import { resolveAgentExecutionEntries } from '../../domain/services/agent-execution-sequence';

export function childDeniedEngines(parent: AgentEntity, inherited: CognitiveEngineRef[] = []): CognitiveEngineRef[] {
  return [...new Map([...inherited, ...(parent.cognitivePolicy?.deniedEngines ?? [])].map((ref) => [`${ref.kind}:${ref.id}`, { ...ref }])).values()];
}

/** Copies policy state while retaining runtime entities used for permission/model resolution. */
export function snapshotChildAgent(child: AgentEntity, denied: CognitiveEngineRef[]): AgentEntity {
  const result = {
    ...child,
    cognitivePolicy: child.cognitivePolicy ? structuredClone(child.cognitivePolicy) : child.cognitivePolicy,
  } as AgentEntity;
  const refs = result.cognitivePolicy
    ? Object.values(result.cognitivePolicy.routes).flatMap((route) => route?.engines ?? [])
    : [
        ...(result.resolvedExecutionSequence ?? []).map((entry) => ({
          kind: entry.type,
          id: entry.id,
        })),
        ...(result.model ? [{ kind: 'model', id: result.model.id }] : []),
        ...(result.fallbackModels ?? []).map((model) => ({
          kind: 'model',
          id: model.id,
        })),
        ...(hasDecisionCapabilities(result) && result.decisionModelId ? [{ kind: 'decision', id: result.decisionModelId }] : []),
      ];
  const blocked = refs.find((ref) => denied.some((item) => item.kind === ref.kind && item.id === ref.id));
  if (blocked) throw new CognitiveOperationUnsupportedError('subagent_selection', 'ancestor_engine_denied', blocked as CognitiveEngineRef);
  return result;
}

export function assertChildGenerationBoundary(parent: AgentEntity, child: AgentEntity, authorizedBinding = false): void {
  if (isDecisionOnly(child)) return;
  if (!authorizedBinding && isDecisionOnly(parent)) throw new System1OnlyUnsupportedError('generative_child');
  assertSystem2Allowed('generative_child');
}

export function childRuntimeModel(agent: AgentEntity, fallback?: ModelEntity): ModelEntity {
  const first = resolveAgentExecutionEntries(agent)[0];
  if (first?.type === 'model') return first.entity as ModelEntity;
  if (first?.type === 'acp') throw new CognitiveOperationUnsupportedError('subagent_selection', 'external_loop_unsupported', { kind: 'acp', id: first.id });
  if (!agent.cognitivePolicy && fallback) return fallback;
  throw new CognitiveOperationUnsupportedError('loop', 'engine_unavailable');
}

function sdkUsage(usage?: DomainLanguageModelUsage): LanguageModelUsage {
  return {
    ...usage,
    inputTokens: usage?.inputTokens,
    outputTokens: usage?.outputTokens,
    totalTokens: usage?.totalTokens,
    inputTokenDetails: {
      noCacheTokens: undefined,
      cacheReadTokens: usage?.cachedInputTokens,
      cacheWriteTokens: undefined,
    },
    outputTokenDetails: {
      textTokens: undefined,
      reasoningTokens: usage?.reasoningTokens,
    },
  };
}

function finishReason(value?: string): FinishReason {
  return ['stop', 'length', 'content-filter', 'tool-calls', 'error', 'other'].includes(value ?? '') ? (value as FinishReason) : 'other';
}

type CorrelatedChildToolResult = {
  toolCallId: string;
  toolName: string;
  output: unknown;
};

/** Correlates runtime evidence and projects a tool-only result without authoring new content. */
class ChildResultCollector {
  private hasText = false;
  private readonly calls = new Map<string, string>();
  private readonly results: CorrelatedChildToolResult[] = [];

  recordText(text: string): void {
    if (text.trim()) this.hasText = true;
  }

  recordCall(chunk: { toolCallId?: string; toolName: string }): void {
    if (chunk.toolCallId) this.calls.set(chunk.toolCallId, chunk.toolName);
  }

  recordResult(chunk: { toolCallId?: string; toolName?: string; output?: unknown }): CorrelatedChildToolResult | undefined {
    const toolName = chunk.toolName ?? (chunk.toolCallId ? this.calls.get(chunk.toolCallId) : undefined);
    if (!toolName) return;
    const result = {
      toolCallId: chunk.toolCallId ?? randomUUID(),
      toolName,
      output: chunk.output,
    };
    if (chunk.toolCallId && this.calls.get(chunk.toolCallId) === toolName) this.results.push(result);
    return result;
  }

  completionText(result: Pick<AssistantGenerationResult, 'text' | 'finishReason'>): string {
    if (this.hasText || result.finishReason === 'error' || result.finishReason === 'tool-calls') return '';
    if (result.text.trim()) return result.text.trim();
    return this.results.length ? JSON.stringify({ toolResults: this.results }) : '';
  }
}

// A private symbol prevents provider-originated raw payloads from impersonating runtime activity.
const CHILD_ADVISOR_EVENT = Symbol('lilka-child-advisor-event');
export function childAdvisorEvent(part: TextStreamPart<ToolSet>): AdvisorStreamEvent | undefined {
  if (part.type !== 'raw' || !part.rawValue || typeof part.rawValue !== 'object') return undefined;
  return (part.rawValue as { [CHILD_ADVISOR_EVENT]?: AdvisorStreamEvent })[CHILD_ADVISOR_EVENT];
}
function isAdvisorEvent(chunk: MessageStreamChunk): chunk is AdvisorStreamEvent {
  return ['advisor-start', 'advisor-text-delta', 'advisor-tool-call', 'advisor-done', 'advisor-error'].includes(chunk.type);
}

/** Transport bridge only: the existing child coordinator keeps ownership of its dialogue. */
export async function* childRuntimeTextStream(
  stream: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>,
): AsyncGenerator<TextStreamPart<ToolSet>, void, unknown> {
  let complete = false;
  const results = new ChildResultCollector();
  try {
    let next = await stream.next();
    while (!next.done) {
      const chunk = next.value;
      if (isAdvisorEvent(chunk)) {
        yield { type: 'raw', rawValue: { [CHILD_ADVISOR_EVENT]: chunk } };
      } else if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') {
        if (chunk.type === 'text-delta') results.recordText(chunk.text);
        yield { ...chunk, id: 'child' };
      } else if (chunk.type === 'tool-call') {
        results.recordCall(chunk);
        yield {
          type: 'tool-call',
          toolCallId: chunk.toolCallId ?? randomUUID(),
          toolName: chunk.toolName,
          input: chunk.input,
        };
      } else if (chunk.type === 'tool-result') {
        const result = results.recordResult(chunk);
        if (result) yield { type: 'tool-result', ...result, input: undefined };
      } else if (chunk.type === 'tool-error')
        yield {
          type: 'tool-error',
          toolCallId: chunk.toolCallId ?? randomUUID(),
          toolName: chunk.toolName ?? '',
          input: undefined,
          error: chunk.error,
        };
      else if (chunk.type === 'error') throw chunk.error;
      else if (chunk.type === 'generation-interrupted') throw new Error(chunk.message);
      next = await stream.next();
    }
    complete = true;
    const text = results.completionText(next.value);
    if (text) yield { type: 'text-delta', id: 'child', text };
    yield {
      type: 'finish',
      finishReason: finishReason(next.value.finishReason),
      rawFinishReason: next.value.finishReason,
      totalUsage: sdkUsage(next.value.usage),
      ...(next.value.providerMetadata ? { providerMetadata: next.value.providerMetadata } : {}),
    };
  } finally {
    if (!complete) await stream.return({ text: '', streamParts: [] });
  }
}

/** Uses the same authorized retrieval and selection services as a top-level Agent. */
export async function prepareChildContext(
  moduleRef: ModuleRef,
  agent: AgentEntity,
  query: string,
  context?: SubagentExecutionContext,
  abortSignal?: AbortSignal,
) {
  const settings = agent.cognitivePolicy?.memory;
  if (settings?.retrieval && settings.maxResults > 0 && settings.scopes.includes(MemoryScopeType.USER) && !context?.userProfileId)
    throw new CognitiveOperationUnsupportedError('memory_selection', 'memory_principal_unavailable');
  const prepare = async () => {
    abortSignal?.throwIfAborted();
    const memory = moduleRef.get(MemoryContextContract, { strict: false });
    const knowledge = moduleRef.get(KnowledgeContextContract, {
      strict: false,
    });
    const selection = moduleRef.get(CognitiveContextSelectionContract, {
      strict: false,
    });
    const [memoryContext, preparedKnowledge] = await Promise.all([
      memory.buildContext({
        agent,
        query,
        projectId: context?.projectId as UUID | undefined,
        conversationId: context?.conversationId as UUID | undefined,
        userProfileId: context?.userProfileId,
        traceId: context?.traceId,
        abortSignal,
      }),
      prepareKnowledgeContext(knowledge, {
        agent,
        agentId: agent.id,
        query,
        projectId: context?.projectId as UUID | undefined,
        traceId: context?.traceId,
        abortSignal,
      }),
    ]);
    abortSignal?.throwIfAborted();
    return selection.select({
      agent,
      query,
      memoryContext,
      knowledge: preparedKnowledge,
      traceId: context?.traceId,
      abortSignal,
    });
  };
  return withCognitivePolicy(agent.cognitivePolicy ?? resolveCognitivePolicy(agent).policy, () =>
    isDecisionOnly(agent) ? withoutSystem2(prepare) : prepare(),
  );
}
