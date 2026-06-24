import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { KnowledgeDocumentEntity } from '../../domain/entities/knowledge-document.entity';
import { KnowledgeDocumentRepository } from '../../domain/repositories/knowledge-document.repository';

@Injectable()
export class TypeOrmKnowledgeDocumentRepository extends KnowledgeDocumentRepository {
  constructor(
    @InjectRepository(KnowledgeDocumentEntity)
    private readonly repo: Repository<KnowledgeDocumentEntity>,
  ) {
    super();
  }

  async save(document: Partial<KnowledgeDocumentEntity>): Promise<KnowledgeDocumentEntity> {
    const entity = this.repo.create(document);
    return this.repo.save(entity);
  }
}
