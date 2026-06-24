export abstract class EmbeddingService {
  abstract embedContent(content: string): Promise<number[]>;
}
