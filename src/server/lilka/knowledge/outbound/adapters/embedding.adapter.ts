import { Injectable } from '@nestjs/common';
import { embed } from 'ai';
import { openai } from '@ai-sdk/openai';
import { EmbeddingService } from '../../domain/contracts/embedding-service.contract';

@Injectable()
export class AiSdkEmbeddingAdapter extends EmbeddingService {
  async embedContent(content: string): Promise<number[]> {
    const { embedding } = await embed({
      model: openai.embedding('text-embedding-3-small'),
      value: content,
    });
    return embedding;
  }
}
