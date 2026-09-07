import { Injectable } from '@nestjs/common';

@Injectable()
export class LocalEmbeddingProviderService {
  private readonly baseUrl = (process.env.LILKA_EMBEDDING_BASE_URL ?? 'http://127.0.0.1:11434').replace(/\/$/, '');
  readonly model = process.env.LILKA_EMBEDDING_MODEL ?? 'nomic-embed-text';

  async embedMany(input: string[]): Promise<number[][] | null> {
    if (input.length === 0) return [];
    try {
      const response = await fetch(`${this.baseUrl}/api/embed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: this.model, input }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) return null;
      const payload = (await response.json()) as { embeddings?: number[][] };
      if (!payload.embeddings || payload.embeddings.length !== input.length) return null;
      const dimension = payload.embeddings[0]?.length ?? 0;
      if (
        dimension === 0 ||
        payload.embeddings.some(
          (embedding) => embedding.length !== dimension || embedding.some((value) => typeof value !== 'number' || !Number.isFinite(value)),
        )
      )
        return null;
      return payload.embeddings;
    } catch {
      return null;
    }
  }

  async health(): Promise<{ available: boolean; model: string }> {
    const result = await this.embedMany(['health check']);
    return { available: Boolean(result?.[0]?.length), model: this.model };
  }
}
