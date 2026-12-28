import { Injectable } from '@nestjs/common';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { ContextHookComposer } from '../../domain/services/context-hooks/context-hook-composer';
import type { ConversationContextPlanExecutorContract } from '../../domain/services/conversation-context-hook.service';
import { HookContentStore } from '../../domain/services/hook-content-store';

@Injectable()
export class ScopedConversationContextPlanExecutor implements ConversationContextPlanExecutorContract {
  constructor(
    private readonly sink: ScopedLifecycleSink,
    private readonly content: HookContentStore,
  ) {}

  async execute(input: Parameters<ConversationContextPlanExecutorContract['execute']>[0]) {
    const identity = input.conversationId ?? input.taskId;
    if (!identity) throw new Error('HOOK_CONTEXT_IDENTITY_REQUIRED');
    const event = {
      boundary: 'context' as const,
      phase: 'before' as const,
      operationId: `context:${input.conversationId ? 'conversation' : 'task'}:${identity}`,
      planRevision: 0,
      runId: input.generationRunId ?? identity,
      projectId: input.projectId ?? undefined,
      agentId: input.agentId,
      conversationId: input.conversationId,
      taskId: input.taskId,
      operationKind: 'assembly',
      signal: input.signal,
    };
    try {
      const initialSections: Record<'instructions' | 'memory' | 'knowledge' | 'files', string[]> = {
        instructions: [],
        memory: [],
        knowledge: [],
        files: [],
      };
      const sessionStartBuffered =
        typeof this.sink.drainSessionStartContext === 'function'
          ? this.sink.drainSessionStartContext({ runId: event.runId, conversationId: event.conversationId })
          : [];
      for (const entry of sessionStartBuffered) {
        initialSections[entry.section].push(entry.content);
      }
      const state = await this.sink.execute(event, {
        context: {
          sections: initialSections,
          query: input.prompt,
          cwd: input.cwd,
          conversationId: input.conversationId,
          taskId: input.taskId,
        },
      });
      if (input.signal?.aborted) throw new Error('HOOK_CONTEXT_CANCELLED');
      const { instructions, turnSections, hasKnowledge } = await this.composeContext(state.context, input.signal);
      await this.sink.execute({ ...event, phase: 'after' }, { context: state.context });
      if (input.signal?.aborted) throw new Error('HOOK_CONTEXT_CANCELLED');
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
    signal?: AbortSignal,
  ): Promise<{ instructions: string[]; turnSections: string[]; hasKnowledge: boolean }> {
    const context = contextValue as
      | {
          sections?: Record<string, string[]>;
          orderedRefs?: Array<{ section: string; contentRef: string }>;
        }
      | undefined;
    const sections = context?.sections ?? {};
    // Hook content refs are resolved through the store; plain sections come
    // from the DotAgents memory runtime and pass through unchanged.
    const resolve = (values: string[] | undefined) =>
      (values ?? []).map((reference) => (reference.startsWith('hook-content:') ? this.content.take(reference) : reference));
    const instructions = resolve(sections.instructions);
    const ordered = context?.orderedRefs?.filter((entry) => entry.section !== 'instructions') ?? [];
    const orderedRefSet = new Set(ordered.map((entry) => entry.contentRef));
    const unorderedTurnRefs = [...(sections.memory ?? []), ...(sections.knowledge ?? []), ...(sections.files ?? [])].filter(
      (reference) => !orderedRefSet.has(reference),
    );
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
    return { instructions, turnSections, hasKnowledge: Boolean(sections.knowledge?.length) };
  }
}
