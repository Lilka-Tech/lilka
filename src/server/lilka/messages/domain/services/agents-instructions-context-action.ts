export interface AgentsInstructionsState {
  contentRef: string | null;
  cwd: string | null;
  parentConversationId?: string | null;
}

interface StatePort {
  read(conversationId: string): Promise<AgentsInstructionsState | null>;
  write(conversationId: string, state: AgentsInstructionsState): Promise<void>;
}

interface InstructionsReader {
  read(cwd: string): Promise<{ contentRef: string; fileId: string } | null>;
}

export class AgentsInstructionsContextAction {
  constructor(
    private readonly states: StatePort,
    private readonly reader: InstructionsReader,
  ) {}

  async execute(input: { conversationId: string; cwd: string; reload?: boolean; clear?: boolean }) {
    const existing = await this.states.read(input.conversationId);
    if (input.clear) {
      await this.states.write(input.conversationId, { contentRef: null, cwd: null, parentConversationId: existing?.parentConversationId });
      return this.result(null, 'cleared');
    }
    if (existing?.parentConversationId) return this.result(existing.contentRef, 'side-chat-inherited');
    if (!input.reload && existing?.contentRef && existing.cwd === input.cwd) return this.result(existing.contentRef, 'cache-hit');
    return this.load(input);
  }

  private async load(input: { conversationId: string; cwd: string }) {
    try {
      const loaded = await this.reader.read(input.cwd);
      await this.states.write(input.conversationId, { contentRef: loaded?.contentRef ?? null, cwd: input.cwd });
      return {
        effect: loaded ? { type: 'context.append' as const, section: 'instructions' as const, contentRef: loaded.contentRef } : null,
        trace: { fileId: loaded?.fileId ?? null, cacheDecision: loaded ? 'loaded' : 'missing', cwd: input.cwd },
      };
    } catch {
      return this.result(null, 'read-error');
    }
  }

  private result(contentRef: string | null, cacheDecision: string) {
    return {
      effect: contentRef ? { type: 'context.append' as const, section: 'instructions' as const, contentRef } : null,
      trace: { fileId: contentRef ? 'cached:AGENTS.md' : null, cacheDecision },
    };
  }
}
