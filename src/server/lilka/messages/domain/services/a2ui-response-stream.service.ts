import { Injectable } from '@nestjs/common';
import { A2uiMessageValidationService } from '@/server/lilka/messages/domain/services/a2ui-message-validation.service';
import { A2uiStreamExtractor, type A2uiStreamExtractorEvent } from '@/server/shared/a2ui/a2ui-stream-extractor';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';

@Injectable()
export class A2uiResponseStreamService {
  constructor(private readonly validation: A2uiMessageValidationService) {}

  createExtractor(): A2uiStreamExtractor {
    return new A2uiStreamExtractor();
  }

  mapEvents(events: A2uiStreamExtractorEvent[]): MessageStreamChunk[] {
    const chunks: MessageStreamChunk[] = [];
    for (const event of events) {
      if (event.kind === 'markdown') {
        if (event.text) chunks.push({ type: 'text-delta', text: event.text });
        continue;
      }
      if (event.kind === 'parse-error') {
        chunks.push({ type: 'a2ui-error', code: event.error, rawLine: event.rawLine });
        continue;
      }
      const validated = this.validation.validateWireMessage(event.message);
      if (!validated.ok) {
        chunks.push({ type: 'a2ui-error', code: validated.error, details: validated.details });
        continue;
      }
      chunks.push({
        type: 'a2ui-message',
        message: validated.message,
        lineIndex: event.lineIndex,
      });
    }
    return chunks;
  }

  pushTextDelta(extractor: A2uiStreamExtractor, delta: string): MessageStreamChunk[] {
    return this.mapEvents(extractor.push(delta));
  }

  flush(extractor: A2uiStreamExtractor): MessageStreamChunk[] {
    return this.mapEvents(extractor.flush());
  }
}
