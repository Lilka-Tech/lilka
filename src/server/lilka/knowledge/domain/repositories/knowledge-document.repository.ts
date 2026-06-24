import type { KnowledgeDocumentEntity } from '../entities/knowledge-document.entity';

export abstract class KnowledgeDocumentRepository {
  abstract save(document: Partial<KnowledgeDocumentEntity>): Promise<KnowledgeDocumentEntity>;
}
