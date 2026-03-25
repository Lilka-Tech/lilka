import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';

type StreamChunk = TextStreamPart<ToolSet> | SubagentStreamEvent;

type StreamResult = {
  index: number;
  result: IteratorResult<StreamChunk, string>;
};

export async function* mergeParallelStreams(
  streams: AsyncGenerator<StreamChunk, string, unknown>[],
): AsyncGenerator<StreamChunk, string[]> {
  const nextChunkPromises = streams.map((stream, index) =>
    stream.next().then((result) => ({ index, result })),
  );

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
      yield result.value;
      nextChunkPromises[index] = streams[index].next().then((r) => ({ index, result: r }));
    }
  }

  return finalOutputs;
}

export function combineParallelOutputs(outputs: string[]): string {
  return outputs.join('\n\n---\n\n');
}
