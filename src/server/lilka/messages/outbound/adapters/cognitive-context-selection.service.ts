import { Injectable } from '@nestjs/common';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { CognitiveContextSelectionContract, type ContextSelectionInput } from '../../domain/contracts/cognitive-context-selection.contract';
import type { PreparedKnowledgeContext } from '../../domain/contracts/knowledge-context.contract';

/** The optional second-stage selector cannot remove system instructions, capabilities or history. */
@Injectable()
export class CognitiveContextSelectionService extends CognitiveContextSelectionContract {
  async select(input: ContextSelectionInput): Promise<{
    memoryContext: MemoryContextBundle;
    knowledge: PreparedKnowledgeContext;
  }> {
    input.abortSignal?.throwIfAborted();
    return { memoryContext: input.memoryContext, knowledge: input.knowledge };
  }
}
