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
    const event = {
      boundary: 'context' as const,
      phase: 'before' as const,
      operationId: `context:${input.conversationId}`,
      planRevision: 0,
      runId: input.generationRunId ?? input.conversationId,
      projectId: input.projectId,
      agentId: input.agentId,
      operationKind: 'assembly',
      signal: input.signal,
    };
    try {
      const state = await this.sink.execute(event, {
        context: {
          sections: { instructions: [], memory: [], knowledge: [], files: [] },
          query: input.prompt,
          cwd: input.cwd,
          conversationId: input.conversationId,
        },
      });
      if (input.signal?.aborted) throw new Error('HOOK_CONTEXT_CANCELLED');
      const { instructions, turnSections } = await this.composeContext(state.context, input.signal);
      await this.sink.execute({ ...event, phase: 'after' }, { context: state.context });
      if (input.signal?.aborted) throw new Error('HOOK_CONTEXT_CANCELLED');
      return {
        revision: 0,
        instructions: instructions.join('\n\n') || null,
        turnContext: turnSections.join('\n\n') || null,
        context: { sections: [...instructions, ...turnSections], tokens: 0 },
      };
    } catch (error) {
      await this.sink.execute({ ...event, phase: input.signal?.aborted ? 'cancel' : 'error' }, {});
      throw error;
    }
  }
  private async composeContext(contextValue: unknown, signal?: AbortSignal): Promise<{ instructions: string[]; turnSections: string[] }> {
    const context = contextValue as
      | {
          sections?: Record<string, string[]>;
          orderedRefs?: Array<{ section: string; contentRef: string }>;
        }
      | undefined;
    const sections = context?.sections ?? {};
    const resolve = (values: string[] | undefined) => (values ?? []).map((reference) => this.content.take(reference));
    const instructions = resolve(sections.instructions);
    const ordered = context?.orderedRefs?.filter((entry) => entry.section !== 'instructions') ?? [];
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
    const turnSections = ordered.length ? composed.context.sections : [...resolve(sections.memory), ...resolve(sections.knowledge), ...resolve(sections.files)];
    return { instructions, turnSections };
  }
}
