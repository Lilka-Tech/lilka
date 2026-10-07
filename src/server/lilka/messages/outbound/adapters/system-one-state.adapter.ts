import type { InstructionBlock } from '../../domain/services/instruction-context';

export type SystemOneChoiceState = {
  instructions: { agent: string; blocks: Array<{ source: string; content: string }> };
  context: Array<{ source: string; content: string }>;
  userMessages: string[];
  observations: unknown[];
  actionPath: Array<Record<string, unknown>>;
};

type ComposeInput = {
  systemPrompt?: string | null;
  instructionBlocks?: InstructionBlock[];
  userMessages: string[];
  observations: unknown[];
  actionPath?: Array<Record<string, unknown>>;
};

const UNTRUSTED_BLOCK_SOURCES = new Set(['conversation', 'knowledge', 'task']);

/** Preserves the Agent's instruction boundary in TypeSafe's structured choice state. */
export class SystemOneStateAdapter {
  compose(input: ComposeInput): SystemOneChoiceState {
    const blocks = (input.instructionBlocks ?? [])
      .filter((block) => block.content.trim())
      .map((block) => ({ source: block.source, content: block.content.trim() }));
    return {
      instructions: {
        agent: input.systemPrompt?.trim() ?? '',
        blocks: blocks.filter((block) => !UNTRUSTED_BLOCK_SOURCES.has(block.source)),
      },
      context: blocks.filter((block) => UNTRUSTED_BLOCK_SOURCES.has(block.source)),
      userMessages: [...input.userMessages],
      observations: [...input.observations],
      actionPath: [...(input.actionPath ?? [])],
    };
  }
}
