import { Injectable } from '@nestjs/common';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import type { StationHarness } from '@/server/shared/types/agency.type';
import { ContextHookComposer } from '../../domain/services/context-hooks/context-hook-composer';
import type { ConversationContextPlanExecutorContract } from '../../domain/services/conversation-context-hook.service';
import { HookContentStore } from '../../domain/services/hook-content-store';

type ContextPlanInput = Parameters<ConversationContextPlanExecutorContract['execute']>[0];

function assertContextActive(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error('HOOK_CONTEXT_CANCELLED');
}

// Native retrieval checks the source before storing ordered refs. Plain hook sections
// (including SessionStart) can combine USER and PROJECT without any scope metadata.
function plainTurnSections(sections: Record<string, string[]>, station?: StationHarness) {
  const { userMemory, projectMemory, knowledge } = station ?? {};
  return {
    memory: userMemory === false || projectMemory === false ? [] : (sections.memory ?? []),
    knowledge: knowledge === false ? [] : (sections.knowledge ?? []),
    files: sections.files ?? [],
  };
}

@Injectable()
export class ScopedConversationContextPlanExecutor implements ConversationContextPlanExecutorContract {
  constructor(
    private readonly sink: ScopedLifecycleSink,
    private readonly content: HookContentStore,
  ) {}

  private contextEvent(input: ContextPlanInput) {
    const identity = input.conversationId ?? input.taskId;
    if (!identity) throw new Error('HOOK_CONTEXT_IDENTITY_REQUIRED');
    // The hook plan may be reused for the same run and agent, but these limits belong to this capture.
    const { userMemory, projectMemory, knowledge } = input.stationHarness ?? {};
    return {
      boundary: 'context' as const,
      phase: 'before' as const,
      operationId: `context:${input.conversationId ? 'conversation' : 'task'}:${identity}`,
      planRevision: 0,
      runId: input.generationRunId ?? identity,
      projectId: input.projectId ?? undefined,
      agentId: input.agentId,
      conversationId: input.conversationId,
      taskId: input.taskId,
      ...(input.stationHarness ? { stationHarness: { userMemory, projectMemory, knowledge } } : {}),
      operationKind: 'assembly',
      signal: input.signal,
    };
  }

  private initialSections({ runId, conversationId }: { runId: string; conversationId?: string }) {
    const sections: Record<'instructions' | 'memory' | 'knowledge' | 'files', string[]> = {
      instructions: [],
      memory: [],
      knowledge: [],
      files: [],
    };
    if (typeof this.sink.drainSessionStartContext === 'function') {
      for (const entry of this.sink.drainSessionStartContext({ runId, conversationId })) {
        sections[entry.section].push(entry.content);
      }
    }
    return sections;
  }

  async execute(input: ContextPlanInput) {
    const event = this.contextEvent(input);
    try {
      const initialSections = this.initialSections(event);
      const state = await this.sink.execute(event, {
        context: {
          sections: initialSections,
          query: input.prompt,
          cwd: input.cwd,
          conversationId: input.conversationId,
          taskId: input.taskId,
        },
      });
      assertContextActive(input.signal);
      const { instructions, turnSections, hasKnowledge } = await this.composeContext(state.context, event.stationHarness, input.signal);
      await this.sink.execute({ ...event, phase: 'after' }, { context: state.context });
      assertContextActive(input.signal);
      return {
        revision: 0,
        hasKnowledge,
        instructions: instructions.join('\n\n') || null,
        turnContext: turnSections.join('\n\n') || null,
        context: { sections: [...instructions, ...turnSections], tokens: 0 },
      };
    } catch (error) {
      await this.sink.execute({ ...event, phase: input.signal?.aborted ? 'cancel' : 'error' }, {});
      throw error;
    }
  }

  private async composeContext(
    contextValue: unknown,
    station: StationHarness | undefined,
    signal?: AbortSignal,
  ): Promise<{ instructions: string[]; turnSections: string[]; hasKnowledge: boolean }> {
    const context = contextValue as
      | {
          sections?: Record<string, string[]>;
          orderedRefs?: Array<{ section: string; contentRef: string }>;
        }
      | undefined;
    const sections = context?.sections ?? {};
    const resolve = (values: string[] | undefined) =>
      (values ?? []).map((reference) => (reference.startsWith('hook-content:') ? this.content.take(reference) : reference));
    const instructions = resolve(sections.instructions);
    const ordered = context?.orderedRefs?.filter((entry) => entry.section !== 'instructions') ?? [];
    const orderedRefSet = new Set(ordered.map((entry) => entry.contentRef));
    const { memory, knowledge, files } = plainTurnSections(sections, station);
    const unorderedTurnRefs = [...memory, ...knowledge, ...files].filter((reference) => !orderedRefSet.has(reference));
    const unorderedTurnSections = resolve(unorderedTurnRefs).filter((text) => text.length > 0);
    const actions = Object.fromEntries(
      ordered.map((entry, index) => [
        String(index),
        {
          run: async () => ({
            op: 'append' as const,
            value: this.content.take(entry.contentRef),
          }),
        },
      ]),
    );
    const composed = await new ContextHookComposer(actions).compose(
      { sections: [], tokens: 0 },
      ordered.map((_, index) => ({
        id: String(index),
        kind: 'inject' as const,
      })),
      signal,
    );
    const turnSections = ordered.length ? [...unorderedTurnSections, ...composed.context.sections] : unorderedTurnSections;
    return { instructions, turnSections, hasKnowledge: knowledge.length > 0 };
  }
}
