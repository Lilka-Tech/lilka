import type { SubagentGenerationResult, SubagentStreamEvent } from '@/server/shared/types/message-generation.type';

export async function drainSubagentStream<T extends SubagentStreamEvent>(
  stream: AsyncGenerator<T, SubagentGenerationResult, unknown>,
): Promise<SubagentGenerationResult> {
  let iterator = await stream.next();
  while (!iterator.done) {
    iterator = await stream.next();
  }
  return iterator.value ?? { text: '' };
}

/** Reads the subagent event embedded in a streamed tool result. */
export function readSubagentEvent(output: unknown): SubagentStreamEvent | undefined {
  if (!output || typeof output !== 'object' || !('subagentEvent' in output)) return undefined;
  return (output as { subagentEvent: SubagentStreamEvent }).subagentEvent;
}
