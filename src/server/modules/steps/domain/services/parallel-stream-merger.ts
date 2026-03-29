import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import type { QualityGateResultEvent, StepContextEvent } from '@/shared/stream-events';

type StreamChunk =
  | TextStreamPart<ToolSet>
  | SubagentStreamEvent
  | StepContextEvent
  | QualityGateResultEvent;

type StreamResult = {
  index: number;
  result: IteratorResult<StreamChunk, string>;
};

function isStepContext(chunk: StreamChunk): chunk is StepContextEvent {
  return 'type' in chunk && chunk.type === 'step-context';
}

export async function* mergeParallelStreams(
  streams: AsyncGenerator<StreamChunk, string, unknown>[],
): AsyncGenerator<StreamChunk, string[]> {
  const nextChunkPromises = streams.map((stream, index) =>
    stream.next().then((result) => ({ index, result })),
  );

  const streamContexts: (StepContextEvent | null)[] = new Array(streams.length).fill(null);
  let lastYieldedIndex = -1;

  const finalOutputs: string[] = new Array(streams.length);
  let activeStreams = streams.length;

  while (activeStreams > 0) {
    const pending = nextChunkPromises.filter(Boolean) as Promise<StreamResult>[];
    if (pending.length === 0) break;

    const { index, result } = await Promise.race(pending);

    if (result.done) {
      finalOutputs[index] = result.value;
      nextChunkPromises[index] = null as unknown as Promise<StreamResult>;
      activeStreams--;
    } else {
      const chunk = result.value;

      if (isStepContext(chunk)) {
        streamContexts[index] = chunk;
        lastYieldedIndex = index;
        yield chunk;
      } else {
        if (index !== lastYieldedIndex && streamContexts[index]) {
          yield streamContexts[index]!;
          lastYieldedIndex = index;
        }
        yield chunk;
      }

      nextChunkPromises[index] = streams[index].next().then((r) => ({ index, result: r }));
    }
  }

  return finalOutputs;
}

export function combineParallelOutputs(outputs: string[]): string {
  return outputs.join('\n\n---\n\n');
}
