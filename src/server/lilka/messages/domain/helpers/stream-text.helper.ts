import type { AppStreamReasoningDelta, AppStreamTextDelta } from '../types/stream-events';

export class StreamTextHelper {
  static getStreamText(chunk: AppStreamTextDelta | AppStreamReasoningDelta): string {
    return chunk.textDelta ?? chunk.delta ?? chunk.text ?? '';
  }
}
