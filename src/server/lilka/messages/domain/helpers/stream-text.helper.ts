import { Injectable } from '@nestjs/common';
import type { AppStreamReasoningDelta, AppStreamTextDelta } from '../types/stream-events';

@Injectable()
export class StreamTextHelper {
  static getStreamText(chunk: AppStreamTextDelta | AppStreamReasoningDelta): string {
    return chunk.textDelta ?? chunk.delta ?? chunk.text ?? '';
  }
}
