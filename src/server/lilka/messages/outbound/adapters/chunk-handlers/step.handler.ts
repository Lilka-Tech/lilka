import { ReasoningTagsHelper } from '@server/lilka/messages/domain/helpers/reasoning-tags.helper';
import type {
  ChunkHandler,
  StreamChunkInput,
  StreamState,
  StreamYield,
} from './chunk-handler.type';

interface StepChunk extends StreamChunkInput {
  type: 'start-step' | 'finish-step';
  text?: string;
}

export class StepHandler implements ChunkHandler {
  *handle(chunk: StreamChunkInput, state: StreamState): Generator<StreamYield> {
    const c = chunk as StepChunk;
    if (c.type === 'finish-step') {
      const stepText = c.text ?? '';
      if (stepText && !state.accumulatedText) {
        const cleaned = ReasoningTagsHelper.stripReasoningTags(stepText).trim();
        if (cleaned) {
          state.accumulatedText += cleaned;
          yield { type: 'text-delta', textDelta: cleaned } as unknown as StreamYield;
        }
      }
    }
  }
}
